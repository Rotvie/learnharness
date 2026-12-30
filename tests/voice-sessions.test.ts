import assert from "node:assert/strict";
import fs from "node:fs";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { fauxAssistantMessage, fauxText, fauxThinking, fauxToolCall } from "@earendil-works/pi-ai";
import type { LhMessage } from "../src/core/native-messages.ts";
import type { VoiceRecord } from "../src/core/voice.ts";
import type { VoicePlanner } from "../src/server/voice-plan.ts";

const temporary = mkdtempSync(join(tmpdir(), "lh-voice-"));
process.env.LH_DATA_DIR = join(temporary, "data");
process.env.LH_AUTH_FILE = join(temporary, "auth.json");
const { BOARD_TOOLS, readConversation, voiceAgentConfig, voiceBrief, voiceEarlier, voiceFollowUp, voicePlanPrompt, voiceVariables } = await import("../src/core/voice.ts");
const list = await import("../app/api/mobile/voice/route.ts");
const one = await import("../app/api/mobile/voice/[id]/route.ts");
const { stores } = await import("../src/server/stores.ts");
const { createChat, getChat, listChats } = await import("../src/server/chats.ts");
const { voiceStore } = await import("../src/store/voice.ts");
const { continueVoiceSession, startVoiceSession } = await import("../src/server/voice-sessions.ts");
const { PLAN_WAIT_MS, planVoiceCall, dropVoiceLesson, preparedVoiceLesson } = await import("../src/server/voice-plan.ts");
const { readLesson } = await import("../src/core/voice-lesson.ts");
const { subscribe } = await import("../src/core/events.ts");
const desktopList = await import("../app/api/voice/route.ts");
const desktopOne = await import("../app/api/voice/[id]/route.ts");
const realFetch = globalThis.fetch;
const previousKey = process.env.ELEVENLABS_API_KEY;
after(() => {
	if (previousKey === undefined) delete process.env.ELEVENLABS_API_KEY; else process.env.ELEVENLABS_API_KEY = previousKey;
	rmSync(temporary, { recursive: true, force: true });
});

const post = (body: unknown) => new Request("http://localhost/api/mobile/voice", { method: "POST", body: JSON.stringify(body) });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const folder = join(temporary, "data", "voice");

type Reply = { status?: number; body?: unknown };
let calls: { method: string; path: string; body: unknown }[] = [];
let answer: (method: string, path: string) => Reply | Promise<Reply>;
const upstream = (method: string, path: string): Reply => {
	if (path.startsWith("/v1/voices/add/")) return { body: { voice_id: "added" } };
	if (path === "/v1/convai/agents/create") return { body: { agent_id: "agent_1" } };
	if (path.startsWith("/v1/convai/conversation/token")) return { body: { token: "call-token" } };
	return { status: 404, body: { detail: "none" } };
};
beforeEach(() => {
	process.env.ELEVENLABS_API_KEY = "secret-key-value-123456789";
	calls = [];
	answer = upstream;
	rmSync(folder, { recursive: true, force: true });
	globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(input));
		assert.equal(url.origin, "https://api.elevenlabs.io");
		const method = init?.method ?? "GET", path = url.pathname + url.search;
		calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
		const reply = await answer(method, path);
		return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
	}) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

const quiz = (id: string, nodeId: string, questionText: string, result: Record<string, unknown>): LhMessage[] => [
	{ role: "assistant", content: [{ type: "toolCall", id, name: "quiz", arguments: { nodeId, question: questionText } }] },
	{ role: "toolResult", toolCallId: id, toolName: "quiz", content: [{ type: "text", text: JSON.stringify(result) }], details: { questionText, dontKnow: result.dontKnow } },
] as unknown as LhMessage[];

async function begin(body: unknown = { topic: "PPO" }) {
	const response = await list.POST(post(body));
	assert.equal(response.status, 200, await response.clone().text());
	return await response.json() as { id: string; topic: string; token: string; variables: Record<string, string> };
}

describe("voice brief", () => {
	it("carries open mistakes, newest first, and drops concepts answered well later", () => {
		const brief = voiceBrief([
			...quiz("a", "rank", "What is rank?", { correct: false, thinking: "number of rows" }),
			...quiz("b", "basis", "What is a basis?", { correct: false }),
			...quiz("c", "basis", "Basis again?", { correct: true }),
			...quiz("d", "ls", "Set up least squares", { dontKnow: true }),
		]);
		assert.deepEqual(brief.split("\n"), ["- No supo: Set up least squares", "- Falló: What is rank? Su razonamiento: number of rows"]);
	});
	it("cannot open a template variable from study text", () => {
		assert.doesNotMatch(voiceBrief(quiz("a", "x", "{{secret__key}}", { correct: false })), /\{\{|\}\}/);
		assert.doesNotMatch(voiceVariables("{{brief}}", "").opening, /\{\{|\}\}/);
	});
	it("survives malformed results and reports an empty history", () => {
		const broken = [{ role: "toolResult", toolCallId: "z", toolName: "quiz", content: [{ type: "text", text: "not json" }] }] as unknown as LhMessage[];
		assert.equal(voiceBrief(broken), "Sin errores recientes registrados.");
	});
});

describe("agent definition", () => {
	it("is private, keeps no recording and holds nothing about the learner", () => {
		const config = voiceAgentConfig("v");
		assert.equal(config.platform_settings.auth.enable_auth, true);
		assert.equal(config.platform_settings.privacy.record_voice, false);
		assert.equal(config.platform_settings.privacy.retention_days, 7);
		assert.match(config.conversation_config.agent.prompt.prompt, /\{\{topic\}\}[\s\S]*\{\{brief\}\}/);
	});
});

describe("a tutor per language", () => {
	it("says everything in the chosen language, with the same tools", () => {
		const es = voiceAgentConfig("v").conversation_config.agent, en = voiceAgentConfig("v", "en").conversation_config.agent;
		assert.deepEqual([es.language, en.language], ["es", "en"]);
		const shape = (value: unknown): unknown => Array.isArray(value) ? value.map(shape)
			: value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "description" && typeof item === "string" ? "" : shape(item)])) : value;
		assert.deepEqual(shape(en.prompt.tools), shape(es.prompt.tools));
		assert.equal(en.prompt.prompt.match(/^(?:#|-) /gm)?.length, es.prompt.prompt.match(/^(?:#|-) /gm)?.length, "both prompts hold the same rules");
		assert.doesNotMatch(JSON.stringify(voiceAgentConfig("v", "en")), /[áéíóúñ¿¡]/i);
		for (const name of ["topic", "brief"]) assert.ok(en.prompt.prompt.includes(`{{${name}}}`));
	});
	it("keeps one agent for each, and remembers the language in the record", async () => {
		await begin();
		const start = await begin({ topic: "PCA", language: "en" });
		await begin({ topic: "PCA", language: "en" });
		const created = calls.filter(call => call.path === "/v1/convai/agents/create").map(call => call.body as ReturnType<typeof voiceAgentConfig>);
		assert.deepEqual(created.map(config => config.conversation_config.agent.language), ["es", "en"]);
		assert.notEqual(created[0]!.conversation_config.tts.voice_id, created[1]!.conversation_config.tts.voice_id);
		assert.match(start.variables.opening!, /^Hi\. Today's topic: PCA\./);
		assert.equal(start.variables.brief, "Free topic: there are no notes.");
		assert.equal(voiceStore.get(start.id)?.language, "en");
		assert.ok(voiceStore.agent("es") && voiceStore.agent("en"));
	});
	it("connects each call to its own language's tutor, also after one was deleted", async () => {
		let made = 0, gone = "";
		answer = (method, path) => path === "/v1/convai/agents/create" ? { body: { agent_id: `made_${++made}` } }
			: gone && path.includes(gone) ? { status: 404 } : upstream(method, path);
		await Promise.all([begin(), begin({ topic: "PCA", language: "en" })]);
		const es = voiceStore.agent("es")!.agentId, en = voiceStore.agent("en")!.agentId;
		assert.notEqual(es, en);
		const languageOf = (id: string) => (calls.filter(call => call.path === "/v1/convai/agents/create")[Number(id.slice(5)) - 1]!.body as ReturnType<typeof voiceAgentConfig>).conversation_config.agent.language;
		assert.deepEqual([languageOf(es), languageOf(en)], ["es", "en"]);
		const token = () => calls.filter(call => call.path.includes("/token")).at(-1)!.path;
		await begin();
		assert.ok(token().endsWith(`agent_id=${es}`));
		await begin({ topic: "PCA", language: "en" });
		assert.ok(token().endsWith(`agent_id=${en}`));
		gone = en;
		await begin({ topic: "PCA", language: "en" });
		assert.equal(voiceStore.agent("es")!.agentId, es);
		assert.equal(languageOf(voiceStore.agent("en")!.agentId), "en");
		assert.ok(token().endsWith(`agent_id=${voiceStore.agent("en")!.agentId}`));
	});
	it("uses Spanish for a phone that does not send one, and refuses others", async () => {
		const start = await begin();
		assert.match(start.variables.opening!, /^Hola/);
		assert.equal(voiceStore.get(start.id)?.language, "es");
		assert.equal((await list.POST(post({ topic: "PCA", language: "fr" }))).status, 400);
	});
	it("writes the notes and the follow-up in it", () => {
		assert.equal(voiceBrief(quiz("a", "x", "What is rank?", { correct: false, thinking: "rows" }), "en"), "- Got wrong: What is rank? Their reasoning: rows");
		const said = { topic: "PCA", understood: ["y"], unclear: ["x"] };
		assert.match(voiceFollowUp({ ...said, language: "en" }), /^I talked through "PCA"[\s\S]*Still open for me:\n- x/);
		assert.match(voiceFollowUp(said), /^Conversé/);
	});
});

describe("hanging up", () => {
	it("tells the phone when the tutor ends the call", () => {
		const { agent, conversation } = voiceAgentConfig("v").conversation_config;
		// ElevenLabs drops `built_in_tools` when `tools` is sent too.
		assert.ok(!("built_in_tools" in agent.prompt));
		assert.deepEqual(agent.prompt.tools.filter(tool => tool.type === "system").map(tool => tool.name), ["end_call", "skip_turn"]);
		// The phone's SDK closes the call on this event, and only on this one.
		assert.ok(conversation.client_events.includes("agent_tool_response"));
	});
});

describe("tutor tools", () => {
	it("matches what the phone can draw", () => {
		const { tools, prompt } = voiceAgentConfig("v").conversation_config.agent.prompt;
		const phone = readFileSync(join(process.cwd(), "mobile/src/lib/voice.ts"), "utf8").match(/DRAWINGS = \[([^\]]+)\]/)![1]!;
		assert.deepEqual(tools.filter(tool => tool.type === "client").map(tool => tool.name), ["show_scene", "show_on_screen", ...phone.match(/draw_\w+/g)!]);
		for (const { name } of tools) assert.ok(prompt.includes(name), name);
		// The tutor waits for the phone only where the phone works something out.
		assert.deepEqual(tools.flatMap(tool => tool.type === "client" && "expects_response" in tool && tool.expects_response ? [tool.name] : []), ["show_scene", "draw_plane"]);
		// Two braces together would be read as a template variable.
		assert.doesNotMatch(JSON.stringify(tools.map(tool => tool.description)), /\{\{/);
	});
});

describe("voice routes", () => {
	it("needs a key, and says so without calling out", async () => {
		delete process.env.ELEVENLABS_API_KEY;
		assert.equal((await (await list.GET()).json()).available, false);
		const response = await list.POST(post({ topic: "PPO" }));
		assert.equal(response.status, 503);
		assert.equal(calls.length, 0);
	});
	it("creates the agent once and never sends the key or agent to the phone", async () => {
		const first = await begin();
		await begin({ topic: "GRPO" });
		assert.equal(calls.filter(call => call.path === "/v1/convai/agents/create").length, 1);
		assert.equal(first.token, "call-token");
		assert.doesNotMatch(JSON.stringify(first), /secret-key|agent_1/);
	});
	it("creates the agent once for two calls at the same time", async () => {
		await Promise.all([begin(), begin()]);
		assert.equal(calls.filter(call => call.path === "/v1/convai/agents/create").length, 1);
	});
	it("keeps each call's notes out of the shared agent", async () => {
		const chat = createChat("Linear Algebra");
		stores.chatStore.saveMessages(chat.id, quiz("a", "rank", "What is rank?", { correct: false }));
		const start = await begin({ chatId: chat.id });
		assert.equal(start.topic, "Linear Algebra");
		assert.match(start.variables.brief ?? "", /What is rank\?/);
		assert.ok(calls.every(call => !JSON.stringify(call.body ?? "").includes("What is rank?")));
	});
	it("updates the agent when its definition changes, and replaces a deleted one", async () => {
		await begin();
		writeFileSync(join(folder, "agent.json"), JSON.stringify({ agentId: "agent_1", hash: "old" }));
		calls = [];
		answer = (method, path) => method === "PATCH" ? { body: {} } : upstream(method, path);
		await begin();
		assert.ok(calls.some(call => call.method === "PATCH" && call.path === "/v1/convai/agents/agent_1"));
		let missing = true;
		calls = [];
		answer = (method, path) => {
			if (path.includes("/token") && missing) { missing = false; return { status: 404 }; }
			return upstream(method, path);
		};
		await begin();
		assert.ok(calls.some(call => call.path === "/v1/convai/agents/create"));
	});
	it("falls back to a default voice when the account cannot add one", async () => {
		answer = (method, path) => path.startsWith("/v1/voices/add/") ? { status: 402 } : upstream(method, path);
		await begin();
		const created = calls.find(call => call.path === "/v1/convai/agents/create")!.body as ReturnType<typeof voiceAgentConfig>;
		assert.equal(created.conversation_config.tts.voice_id, "EXAVITQu4vr4xnSDxMaL");
	});
	it("explains a refused key and leaves no session behind", async () => {
		answer = () => ({ status: 401 });
		const response = await list.POST(post({ topic: "PPO" }));
		assert.equal(response.status, 502);
		assert.match((await response.json()).error, /refused the key/);
		assert.ok(!existsSync(folder) || readdirSync(folder).every(name => !name.startsWith("voice_")));
	});
	it("rejects bad input", async () => {
		assert.equal((await list.POST(post({ topic: "x".repeat(201) }))).status, 400);
		assert.equal((await list.POST(post({}))).status, 400);
		assert.equal((await list.POST(post({ chatId: "nope" }))).status, 404);
		assert.equal((await one.GET(new Request("http://x"), context("../../auth"))).status, 404);
		const { id } = await begin();
		assert.equal((await one.POST(post({ conversationId: "../x" }), context(id))).status, 400);
	});
	it("saves the finished call once ElevenLabs has read it, even if the phone never said it ended", async () => {
		const { id } = await begin();
		assert.deepEqual((await (await list.GET()).json()).sessions, [], "a call that never connected is not listed");
		await one.POST(post({ conversationId: "conv_1" }), context(id));
		let state = "processing";
		answer = (method, path) => path === "/v1/convai/conversations/conv_1" ? { body: {
			status: state, metadata: { call_duration_secs: 95 },
			transcript: [
				{ role: "agent", message: "[warm] Hola", tool_calls: [{ tool_name: "show_on_screen", params_as_json: "{\"title\":\"Ratio\",\"markdown\":\"$r$\"}" }] },
				{ role: "user", message: "..." },
				{ role: "user", message: "Es un cociente" },
			],
			analysis: { data_collection_results: { understood: { value: "- El ratio compara políticas" }, unclear: { value: "Por qué se recorta\nVacío" } } },
		} } : upstream(method, path);
		assert.equal((await (await one.GET(new Request("http://x"), context(id))).json()).status, "active");
		state = "done";
		const saved = await (await one.GET(new Request("http://x"), context(id))).json();
		assert.equal(saved.status, "done");
		assert.equal(saved.busy, false);
		assert.deepEqual(saved.turns, [{ role: "tutor", text: "Hola" }, { role: "learner", text: "Es un cociente" }]);
		assert.deepEqual(saved.boards, [{ title: "Ratio", markdown: "$r$" }]);
		assert.deepEqual([saved.understood, saved.unclear], [["El ratio compara políticas"], ["Por qué se recorta"]]);
		assert.ok(!("conversationId" in saved));
		calls = [];
		await one.GET(new Request("http://x"), context(id));
		assert.equal(calls.length, 0, "a finished call is final");
		// A late report from the phone must not undo the recap.
		const late = await (await one.POST(post({ conversationId: "conv_1", ended: true }), context(id))).json();
		assert.equal(late.status, "done");
		assert.equal((await one.POST(post({ conversationId: "conv_2" }), context(id))).status, 409);
	});
	it("brings home a call whose phone closed, without being asked for it", async () => {
		const { id } = await begin();
		await one.POST(post({ conversationId: "conv_9" }), context(id));
		answer = (method, path) => path === "/v1/convai/conversations/conv_9" ? { body: { status: "done", metadata: { call_duration_secs: 1200 }, transcript: [] } } : upstream(method, path);
		calls = [];
		await list.GET();
		assert.equal(calls.length, 0, "a call that may still be running is left alone");
		const file = join(folder, `${id}.json`);
		const saved = JSON.parse(readFileSync(file, "utf8"));
		writeFileSync(file, JSON.stringify({ ...saved, startedAt: new Date(Date.now() - 30 * 60_000).toISOString() }));
		await list.GET();
		await list.GET();
		await new Promise(resolve => setTimeout(resolve, 50));
		assert.equal(calls.filter(call => call.path.endsWith("/conv_9")).length, 1);
		const listed = (await (await list.GET()).json()).sessions.find((item: { id: string }) => item.id === id);
		assert.deepEqual([listed.status, listed.seconds], ["done", 1200]);
	});
	it("writes only inside the voice folder", async () => {
		const before = readdirSync(join(temporary, "data", "chats"));
		await begin();
		assert.deepEqual(readdirSync(join(temporary, "data", "chats")), before);
		assert.doesNotMatch(readdirSync(folder).map(name => readFileSync(join(folder, name), "utf8")).join(), /secret-key|call-token/);
	});
});
describe("reading a call", () => {
	it("keeps drawings with their formula, and nothing from other tools", () => {
		const call = (tool_name: string, params: unknown) => ({ tool_name, params_as_json: JSON.stringify(params) });
		const { boards } = readConversation({ transcript: [{ role: "agent", message: "Mira", tool_calls: [
			call("draw_bars", { title: "Policy", items: [{ label: "a", value: 1 }], latex: "$\\pi$" }),
			call("draw_flow", { title: "Ciclo", steps: ["a", "b"] }),
			call("show_on_screen", { title: "Fórmula", markdown: "$x$", with_drawing: true }), call("show_on_screen", { title: "Sola", markdown: "$y$" }),
			call("end_call", { reason: "fin" }), { tool_name: "draw_plane", params_as_json: "{" },
		] }] });
		assert.deepEqual(boards, [
			{ title: "Policy", markdown: "$$\n\\pi\n$$", visual: { tool: "draw_bars", items: [{ label: "a", value: 1 }] } },
			{ title: "Ciclo", markdown: "", visual: { tool: "draw_flow", steps: ["a", "b"] } },
			{ title: "Fórmula", markdown: "$x$", visual: { tool: "draw_flow", steps: ["a", "b"] } },
			{ title: "Sola", markdown: "$y$" },
		]);
	});
	it("leaves out a construction the phone refused", () => {
		const call = (request_id: string, title: string) => ({ request_id, tool_name: "draw_plane", params_as_json: JSON.stringify({ title, shapes: [] }) });
		const { boards } = readConversation({ transcript: [
			{ role: "agent", tool_calls: [call("a", "Rechazada")] },
			{ role: "agent", tool_results: [{ request_id: "a", tool_name: "draw_plane", result_value: "Not drawn: that line is vertical." }] },
			{ role: "agent", tool_calls: [call("b", "Dibujada")] },
			{ role: "agent", tool_results: [{ request_id: "b", tool_name: "draw_plane", result_value: "Drawn. P = (-1, 0), on the x axis." }] },
		] });
		assert.deepEqual(boards.map(board => board.title), ["Dibujada"]);
	});
	it("tolerates missing parts", () => {
		assert.deepEqual(readConversation(null), { settled: false, seconds: 0, turns: [], boards: [], understood: [], unclear: [] });
	});
});

describe("voice on the computer", () => {
	const finished = (chatId: string | null = null, status: "done" | "processing" = "done") => {
		const id = `voice_${Math.random().toString(36).slice(2).padEnd(12, "0")}`;
		voiceStore.save({ version: 1, id, topic: "PCA", chatId, startedAt: "2026-12-27T21:00:00.000Z", conversationId: "conv_1", status, seconds: 1200, turns: [], boards: [], understood: ["Usa los eigenvectores"], unclear: ["Por qué se centra"] });
		return id;
	};
	const models = () => stores.settingsStore.writeSettings({ version: 1, models: Object.fromEntries(["strong", "cheap", "vision"].map(slot => [slot, { model: { provider: "anthropic", id: "x" }, thinkingLevel: "medium" }])) } as never);
	const sent: { id: string; text: string }[] = [];
	const accept = async (id: string, input: unknown) => { sent.push({ id, text: (input as { text: string }).text }); return Response.json({ ok: true }); };
	beforeEach(() => { sent.length = 0; models(); });

	it("lists and opens what the phone saved, without a key or a call out", async () => {
		delete process.env.ELEVENLABS_API_KEY;
		const chat = createChat("Linear Algebra");
		const id = finished(chat.id);
		assert.deepEqual((await (await desktopList.GET()).json()).sessions, [{ id, topic: "PCA", startedAt: "2026-12-27T21:00:00.000Z", status: "done", seconds: 1200 }]);
		const recap = await (await desktopOne.GET(new Request("http://x"), context(id))).json();
		assert.deepEqual(recap.chat, { id: chat.id, title: "Linear Algebra" });
		assert.ok(!("conversationId" in recap));
		assert.equal((await desktopOne.GET(new Request("http://x"), context("voice_missing00"))).status, 404);
		assert.equal(calls.length, 0);
	});
	it("announces every saved change", () => {
		const seen: string[] = [];
		const stop = subscribe(event => { seen.push(event.type); });
		finished();
		stop();
		assert.deepEqual(seen, ["voice-changed"]);
	});
	it("continues a loose conversation in a new session, once", async () => {
		const id = finished();
		const [first, second] = await Promise.all([continueVoiceSession(id, accept), continueVoiceSession(id, accept)]);
		const { chatId } = await first.json();
		assert.equal((await second.json()).chatId, chatId);
		assert.equal((await (await continueVoiceSession(id, accept)).json()).chatId, chatId);
		assert.equal(getChat(chatId)?.title, "PCA");
		assert.equal(getChat(chatId)?.settings?.model?.id, "x");
		assert.deepEqual(sent, [{ id: chatId, text: voiceFollowUp(voiceStore.get(id)!) }]);
		assert.equal(voiceStore.get(id)?.chatId, chatId);
	});
	it("continues in its own session, and starts another only if that one was deleted", async () => {
		const chat = createChat("Statistics");
		const id = finished(chat.id);
		assert.equal((await (await continueVoiceSession(id, accept)).json()).chatId, chat.id);
		stores.chatStore.deleteChat(chat.id);
		const { chatId } = await (await continueVoiceSession(id, accept)).json();
		assert.notEqual(chatId, chat.id);
		assert.equal(sent.length, 2);
	});
	it("reuses the new session when the first send fails", async () => {
		const id = finished();
		const refused = await continueVoiceSession(id, async () => new Response("Choose a model.", { status: 503 }));
		assert.equal(refused.status, 503);
		assert.equal((await refused.json()).error, "Choose a model.");
		const count = listChats().length, linked = voiceStore.get(id)?.chatId;
		assert.equal(voiceStore.get(id)?.sentAt, undefined);
		assert.equal((await (await continueVoiceSession(id, accept)).json()).chatId, linked);
		assert.equal(listChats().length, count);
	});
	it("never answers an open question, and creates nothing it cannot use", async () => {
		const chat = createChat("Open");
		stores.chatStore.saveMessages(chat.id, [{ ...fauxAssistantMessage([fauxToolCall("probe", { question: "Closest planet?", options: [{ label: "Venus", value: "venus" }, { label: "Mercury", value: "mercury" }], correctAnswer: "mercury", explanation: "" }, { id: "q" })], { stopReason: "toolUse" }), id: "assistant_q" } as LhMessage]);
		const open = await continueVoiceSession(finished(chat.id), accept);
		assert.equal(open.status, 409);
		assert.match((await open.json()).error, /open question/);
		const count = listChats().length;
		assert.equal((await continueVoiceSession(finished(null, "processing"), accept)).status, 409);
		stores.settingsStore.writeSettings({ version: 1 } as never);
		assert.equal((await continueVoiceSession(finished(), accept)).status, 503);
		assert.equal(listChats().length, count);
		assert.equal(sent.length, 0);
	});
	it("writes only the points that exist", () => {
		assert.doesNotMatch(voiceFollowUp({ topic: "PCA", understood: [], unclear: ["x"] }), /Pude explicar/);
		assert.match(voiceFollowUp({ topic: "PCA", understood: ["y"], unclear: [] }), /Compruébalo/);
	});
});

describe("deleting a conversation", () => {
	const at = (id: string) => join(folder, `${id}.json`);
	const remove = (id: string) => one.DELETE(new Request("http://x", { method: "DELETE" }), context(id));
	const save = (overrides: Partial<VoiceRecord> = {}) => {
		const id = `voice_${Math.random().toString(36).slice(2).padEnd(12, "0")}`;
		voiceStore.save({ version: 1, id, topic: "PCA", chatId: null, startedAt: "2026-12-27T21:00:00.000Z", conversationId: "conv_1", issuedId: "conv_1", status: "done", seconds: 60, turns: [], boards: [], understood: [], unclear: ["x"], ...overrides });
		return id;
	};
	const deletions = () => calls.filter(call => call.method === "DELETE").map(call => call.path);
	const accepts = (method: string, path: string) => method === "DELETE" ? {} : upstream(method, path);
	/** Holds the next request that matches until released. */
	const hold = (matches: (method: string, path: string) => boolean) => {
		const answered = globalThis.fetch, gate = Promise.withResolvers<void>(), reached = Promise.withResolvers<void>();
		globalThis.fetch = (async (input: string, init?: RequestInit) => {
			const response = await answered(input, init);
			if (matches(init?.method ?? "GET", new URL(input).pathname)) { reached.resolve(); await gate.promise; }
			return response;
		}) as typeof fetch;
		return { reached: reached.promise, release: gate.resolve };
	};

	it("removes the record here and on ElevenLabs, announces it, and can be repeated", async () => {
		answer = accepts;
		const id = save();
		const seen: string[] = [];
		const stop = subscribe(event => { seen.push(event.type); });
		const response = await desktopOne.DELETE(new Request("http://x", { method: "DELETE" }), context(id));
		stop();
		assert.deepEqual(await response.json(), { ok: true, remote: true });
		assert.deepEqual(seen, ["voice-changed"]);
		assert.equal(existsSync(at(id)), false);
		assert.deepEqual(deletions(), ["/v1/convai/conversations/conv_1"]);
		assert.equal((await one.GET(new Request("http://x"), context(id))).status, 404);
		assert.equal((await one.POST(post({ conversationId: "conv_1", ended: true }), context(id))).status, 404);
		assert.equal((await remove(id)).status, 200);
		assert.equal(deletions().length, 1);
		assert.equal(existsSync(at(id)), false);
	});
	it("remembers the id ElevenLabs issued, and never shows it", async () => {
		answer = (method, path) => path.startsWith("/v1/convai/conversation/token") ? { body: { token: "t", conversation_id: "conv_issued" } } : upstream(method, path);
		const start = await begin();
		assert.equal(voiceStore.get(start.id)?.issuedId, "conv_issued");
		assert.doesNotMatch(JSON.stringify(start), /conv_issued/);
		assert.doesNotMatch(await (await one.POST(post({ conversationId: "conv_issued" }), context(start.id))).text(), /conv_issued/);
	});
	it("never deletes on ElevenLabs a call it did not issue for this record", async () => {
		answer = accepts;
		for (const issuedId of [undefined, "conv_other"]) {
			const id = save({ issuedId });
			assert.deepEqual(await (await remove(id)).json(), { ok: true, remote: false });
			assert.equal(existsSync(at(id)), false);
		}
		assert.deepEqual(deletions(), []);
	});
	it("still deletes here when ElevenLabs fails, and says so", async () => {
		for (const [status, remote] of [[500, false], [401, false], [404, true]] as const) {
			answer = () => ({ status });
			const id = save();
			assert.deepEqual(await (await remove(id)).json(), { ok: true, remote });
			assert.equal(existsSync(at(id)), false);
		}
		delete process.env.ELEVENLABS_API_KEY;
		assert.equal((await (await remove(save())).json()).remote, false);
	});
	it("claims nothing about a lost call it cannot check", async () => {
		answer = accepts;
		assert.equal((await (await remove(save({ status: "lost", issuedId: undefined }))).json()).remote, false);
		assert.deepEqual(deletions(), []);
		answer = () => ({ status: 404 });
		assert.equal((await (await remove(save({ status: "lost" }))).json()).remote, true);
	});
	it("refuses a call that may be running, and frees a stuck one", async () => {
		answer = accepts;
		const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
		for (const status of ["active", "processing"] as const) {
			const running = save({ status, startedAt: ago(24) });
			assert.equal((await remove(running)).status, 409);
			assert.ok(existsSync(at(running)));
			assert.equal((await remove(save({ status, startedAt: ago(26) }))).status, 200);
		}
		assert.equal(deletions().length, 2);
	});
	it("refuses bad ids, and never calls an unreadable record deleted", async () => {
		for (const id of ["../../auth", "agent", "voice_x"]) assert.equal((await remove(id)).status, 400);
		const id = save();
		writeFileSync(at(id), "{broken");
		assert.equal((await remove(id)).status, 500);
		assert.ok(existsSync(at(id)));
		// The folder itself cannot be looked into.
		rmSync(at(id));
		const denied = mock.method(fs, "statSync", () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
		try { assert.equal((await remove(id)).status, 500); } finally { denied.mock.restore(); }
		assert.equal((await remove(id)).status, 200);
	});
	it("does not come back when its recap arrives late, or fails to", async () => {
		for (const reply of [{ body: { status: "done", transcript: [] } }, { body: { status: "processing" } }, { status: 404 }] as Reply[]) {
			const id = save({ status: "processing" });
			answer = (method, path) => method === "DELETE" ? {} : path.endsWith("/conversations/conv_1") ? reply : upstream(method, path);
			const held = hold((method, path) => method === "GET" && path.endsWith("/conversations/conv_1"));
			const reading = one.GET(new Request("http://x"), context(id));
			await held.reached;
			assert.equal((await remove(id)).status, 200);
			held.release();
			assert.equal((await reading).status, 404);
			assert.equal(existsSync(at(id)), false);
		}
	});
	it("does not come back when the phone's report is still arriving", async () => {
		answer = accepts;
		const id = save();
		const body = Promise.withResolvers<unknown>();
		const report = one.POST({ json: () => body.promise } as Request, context(id));
		assert.equal((await remove(id)).status, 200);
		body.resolve({ conversationId: "conv_1", ended: true });
		assert.equal((await report).status, 404);
		assert.equal(existsSync(at(id)), false);
	});
	it("waits for a recap being sent, also from another route module, and keeps the session", async () => {
		answer = accepts;
		stores.settingsStore.writeSettings({ version: 1, models: Object.fromEntries(["strong", "cheap", "vision"].map(slot => [slot, { model: { provider: "anthropic", id: "x" }, thinkingLevel: "medium" }])) } as never);
		const id = save();
		const turn = Promise.withResolvers<Response>();
		const sending = continueVoiceSession(id, () => turn.promise);
		// Next.js can load one copy of this module per route.
		const copy = `../src/server/voice-sessions.ts?copy=1`;
		const other = await import(copy) as typeof import("../src/server/voice-sessions.ts");
		assert.notEqual(other.continueVoiceSession, continueVoiceSession, "a second copy of the module");
		assert.equal((await other.deleteVoiceSession(id)).status, 409);
		turn.resolve(Response.json({ ok: true }));
		const { chatId } = await (await sending).json();
		assert.equal((await other.deleteVoiceSession(id)).status, 200);
		assert.ok(getChat(chatId));
	});
	it("leaves the conversations that went on from it", async () => {
		answer = accepts;
		const first = save(), second = save({ continues: first });
		await remove(first);
		assert.equal(voiceStore.get(second)?.continues, first);
		assert.equal((await list.POST(post({ fromId: second }))).status, 200);
		assert.equal((await list.POST(post({ fromId: first }))).status, 404);
	});
});

describe("going on from an earlier conversation", () => {
	const talk = (id: string, extra: Record<string, unknown> = {}) => {
		voiceStore.save({ version: 1, id, topic: "ECC", language: "es", chatId: null, startedAt: "2026-12-28T12:00:00.000Z", conversationId: `conv_${id}`, status: "done", seconds: 600,
			turns: [{ role: "tutor", text: "Queda pendiente {{plan}}." }], boards: [], understood: ["El opuesto es el reflejo"], unclear: ["Por qué el espía no obtiene abG."], ...extra });
		return id;
	};
	it("starts with what was open and knows what was explained, also in older talks", async () => {
		const chat = createChat("Cryptography");
		const oldest = talk("voice_oldest000", { unclear: ["Por qué se eligieron las curvas"], understood: ["La recta corta en tres puntos"] });
		const latest = talk("voice_latest000", { continues: oldest, chatId: chat.id });
		let planned = "";
		const response = await startVoiceSession(post({ fromId: latest, plan: true }), async ({ topic, brief }) => { planned = `${topic} ${brief}`; throw new Error("offline"); });
		assert.equal(response.status, 200);
		const { id, topic, variables } = await response.json();
		assert.equal(topic, "ECC");
		assert.equal(variables.opening, "Hola. Seguimos con ECC. Nos quedó pendiente esto: Por qué el espía no obtiene abG. ¿Empezamos por ahí?");
		assert.match(variables.plan, /empezando por lo que quedó pendiente/);
		for (const part of [/Quedó pendiente:\n- Por qué el espía/, /quizá ya resuelto:\n- Por qué se eligieron/, /El opuesto es el reflejo\n- La recta corta/, /Tutor: Queda pendiente/]) assert.match(variables.brief, part);
		assert.doesNotMatch(variables.brief, /\{\{|\}\}/);
		assert.ok(planned.includes(variables.brief), "the plan is made from the same notes");
		const record = voiceStore.get(id)!;
		assert.deepEqual([record.continues, record.chatId, record.understood], [latest, chat.id, []]);
		assert.equal(voiceStore.get(latest)?.seconds, 600);
	});
	it("goes on without a deleted session, a missing older talk, an endless chain or open points", async () => {
		const { id, variables } = await begin({ fromId: talk("voice_loop00000", { continues: "voice_loop00000", chatId: "gone", unclear: [] }) });
		assert.equal(voiceStore.get(id)?.chatId, null);
		assert.match(variables.opening!, /¿Qué quieres entender mejor ahora\?$/);
		await begin({ fromId: talk("voice_orphan000", { continues: "voice_missing00" }) });
	});
	it("speaks the language of that talk unless another is chosen", async () => {
		const fromId = talk("voice_english00", { language: "en", unclear: ["Why the spy fails"] });
		assert.match((await begin({ fromId })).variables.opening!, /We left this open: Why the spy fails\. Shall/);
		assert.doesNotMatch((await begin({ fromId, language: "es" })).variables.opening!, /spy/);
	});
	it("refuses an unfinished, lost or missing talk, and a second topic", async () => {
		for (const [body, status] of [
			[{ fromId: talk("voice_pending00", { status: "processing" }) }, 409], [{ fromId: talk("voice_lost00000", { status: "lost" }) }, 409],
			[{ fromId: "voice_missing00" }, 404], [{ fromId: talk("voice_fine00000"), topic: "PCA" }, 400], [{ fromId: 3 }, 400],
		] as const) assert.equal((await list.POST(post(body))).status, status);
		assert.equal(calls.length, 0);
	});
	it("lets a newer talk settle an older doubt, and hides nothing it did not show", () => {
		const notes = voiceEarlier([{ turns: [], unclear: ["z"], understood: ["Por qué se centra"] }, { turns: [], unclear: ["Por qué se centra", "otra"], understood: [] }]);
		assert.match(notes, /quizá ya resuelto:\n- otra\n/);
		assert.match(notes, /según el resumen:\n- Por qué se centra/);
		const many = Array.from({ length: 7 }, (_, index) => `duda ${index}`);
		assert.match(voiceEarlier([{ turns: [], unclear: many, understood: [] }, { turns: [], unclear: ["duda 6"], understood: [] }]), /quizá ya resuelto:\n- duda 6/);
	});
	it("keeps the end of a long goodbye, where the open points are", () => {
		const text = `${"Explicaste bien esto. ".repeat(60)}Queda pendiente el logaritmo discreto.`;
		assert.match(voiceEarlier([{ turns: [{ role: "tutor", text }], unclear: [], understood: [] }]), /Tutor: ….*Queda pendiente el logaritmo discreto\.$/);
	});
	it("stays short however long the talks were", async () => {
		const long = Array.from({ length: 12 }, (_, index) => `${index} ${"x".repeat(900)}`);
		const { variables } = await begin({ fromId: talk("voice_long00000", { understood: long, unclear: long, turns: long.map(text => ({ role: "learner", text })) }) });
		assert.ok(variables.brief!.length < 6500, String(variables.brief!.length));
	});
});

describe("the plan before a call", () => {
	const parts = { es: ["Meta", "Motivación", "Pasos", "Límites", "Errores comunes", "Datos críticos", "Explicación final"], en: ["Goal", "Motivation", "Steps", "Limits", "Common mistakes", "Critical facts", "Final explanation"] };
	const whole = (language: "es" | "en" = "es") => parts[language].map(part => `## ${part}\ntext {{x}}`).join("\n");
	const start = async (planner: VoicePlanner, body: Record<string, unknown> = {}) => {
		const response = await startVoiceSession(post({ topic: "ECC", plan: true, ...body }), planner);
		assert.equal(response.status, 200);
		return await response.json() as { id: string; variables: Record<string, string> };
	};
	it("asks for every part it later requires", () => {
		for (const language of ["es", "en"] as const) {
			const { system } = voicePlanPrompt("ECC", "", language);
			for (const part of parts[language]) assert.ok(system.includes(`\n## ${part}\n`), part);
			assert.ok(voiceAgentConfig("v", language).conversation_config.agent.prompt.prompt.includes("{{plan}}"));
		}
	});
	it("reaches the call and the record, and cannot open a variable", async () => {
		const { id, variables } = await start(async ({ topic, language }) => { assert.deepEqual([topic, language], ["ECC", "en"]); return whole("en"); }, { language: "en" });
		assert.match(variables.plan!, /^## Goal/);
		assert.doesNotMatch(variables.plan!, /\{\{|\}\}/);
		assert.equal(voiceStore.get(id)?.plan, variables.plan);
		assert.ok(!("plan" in await (await one.GET(new Request("http://x"), context(id))).json()));
		assert.ok(calls.every(call => !JSON.stringify(call.body ?? "").includes("text { {x")), "the shared agent never holds it");
	});
	it("never stops a call: failed, incomplete, cut or endless plans are left out", async () => {
		for (const planner of [async () => { throw new Error("offline"); }, async () => "## Meta\nsolo esto", async () => whole() + "x".repeat(7000)]) {
			const { id, variables } = await start(planner);
			assert.match(variables.plan!, /^No hay plan/);
			assert.equal(voiceStore.get(id)?.plan, undefined);
		}
		const late = new AbortController();
		const waiting = planVoiceCall({ topic: "ECC", brief: "", language: "es", signal: late.signal }, () => new Promise(() => {}));
		late.abort();
		assert.deepEqual(await waiting, { plan: null, scenes: [] });
	});
	it("is only made for a phone that can wait, and stops when the call cannot start", async () => {
		let asked = 0;
		const old = await start(async () => { asked++; return whole(); }, { plan: undefined });
		assert.equal(asked, 0);
		assert.match(old.variables.plan!, /^No hay plan/);
		answer = () => ({ status: 401 });
		let stopped = false;
		const refused = await startVoiceSession(post({ topic: "ECC", plan: true }), ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => { stopped = true; reject(new Error("stopped")); })));
		assert.equal(refused.status, 502);
		assert.ok(stopped);
	});
	it("is made by the app's own route, which Next.js calls with a second argument", async () => {
		// No strong model is set here: the reason shows that the real planner ran.
		stores.settingsStore.writeSettings({ version: 1 } as never);
		const warn = console.warn, said: string[] = [];
		console.warn = (line: string) => { said.push(line); };
		try { assert.equal((await (list.POST as (...args: unknown[]) => Promise<Response>)(post({ topic: "ECC", plan: true }), { params: undefined })).status, 200); }
		finally { console.warn = warn; }
		assert.match(said.join(), /no strong model is set/);
	});
	const scenes = [
		{ id: "s1", tool: "draw_flow", args: { title: "Ciclo", steps: ["a", "b"], latex: "x" }, shows: "El ciclo", ask: "¿Qué sigue?" },
		{ id: "s2", tool: "show_on_screen", args: { title: "Fórmula", markdown: "$y$", with_drawing: true }, shows: "La fórmula", after: "s1" },
	];
	const written = `${whole()}\n<scenes>\n${JSON.stringify(scenes)}\n</scenes>`;
	it("brings its boards, and leaves out the ones that cannot be used", () => {
		const read = (list: unknown) => readLesson(`plan\n<scenes>\`\`\`json\n${JSON.stringify(list)}\n\`\`\`</scenes>`, BOARD_TOOLS).scenes.map(scene => scene.id);
		assert.deepEqual(read(scenes), ["s1", "s2"]);
		assert.deepEqual(read([scenes[1], scenes[0], scenes[0]]), ["s1"], "an answer needs its question before it, and a name is used once");
		assert.deepEqual(read([{ ...scenes[0], tool: "end_call" }, { ...scenes[0], args: {} }, null, 3]), []);
		const [, formula] = readLesson(`plan<scenes>${JSON.stringify([scenes[0], { ...scenes[1], explain: " Dos\n frases. " }])}</scenes>`, BOARD_TOOLS).scenes;
		assert.equal(formula?.args.with_drawing, false, "it looks the same wherever the talk opens it");
		assert.equal(formula?.explain, "Dos frases.");
		assert.deepEqual(readLesson("plan", BOARD_TOOLS), { plan: "plan", scenes: [] });
		assert.deepEqual(readLesson("plan <scenes>[{", BOARD_TOOLS), { plan: "plan", scenes: [] });
	});
	it("is prepared once while the phone asks again, and reused if the call did not connect", async () => {
		let asked = 0, finish = (_: string) => {};
		const planner: VoicePlanner = ({ scenes: wanted }) => { asked++; assert.ok(wanted); return new Promise(resolve => { finish = resolve; }); };
		const request = { topic: "ECC", brief: "", language: "es" as const };
		assert.equal(await preparedVoiceLesson("lesson-a", request, planner, { poll: 5 }), null);
		const both = [preparedVoiceLesson("lesson-a", request, planner), preparedVoiceLesson("lesson-a", request, planner)];
		finish(written);
		assert.deepEqual((await Promise.all(both)).map(lesson => lesson?.scenes.length), [2, 2]);
		assert.equal((await preparedVoiceLesson("lesson-a", request, planner))?.scenes.length, 2);
		assert.equal(asked, 1);
		assert.equal(await preparedVoiceLesson("lesson-a", { ...request, topic: "PCA" }, planner, { poll: 5 }), null);
		assert.equal(asked, 2, "another topic is another lesson");
		dropVoiceLesson("lesson-a");
	});
	it("stops when the phone leaves or time runs out, and a failed one is tried again", async () => {
		let stopped = 0, asked = 0;
		const endless: VoicePlanner = ({ signal }) => { asked++; return new Promise((_, reject) => signal.addEventListener("abort", () => { stopped++; reject(new Error("stopped")); })); };
		const request = { topic: "ECC", brief: "", language: "es" as const };
		assert.equal(await preparedVoiceLesson("lesson-b", request, endless, { poll: 5, left: 5 }), null);
		await new Promise(resolve => setTimeout(resolve, 40));
		assert.equal(stopped, 1);
		assert.deepEqual(await preparedVoiceLesson("lesson-b", request, endless, { limit: 10 }), { plan: null, scenes: [] });
		assert.equal(await preparedVoiceLesson("lesson-b", request, endless, { poll: 5 }), null);
		assert.equal(asked, 3);
		dropVoiceLesson("lesson-b");
	});
	it("gives the call its boards, saves them, and shows them in the recap", async () => {
		const response = await startVoiceSession(post({ topic: "ECC", lesson: "lesson-cccc" }), async () => written);
		const start = await response.json() as { id: string; scenes: unknown; variables: Record<string, string> };
		const alone = [scenes[0], { ...scenes[1], args: { ...scenes[1]!.args, with_drawing: false } }];
		assert.deepEqual(start.scenes, alone);
		assert.match(start.variables.scenes!, /^No hay escenas/, "the phone writes the list it can draw");
		const call = (request_id: string, id: string) => ({ request_id, tool_name: "show_scene", params_as_json: JSON.stringify({ id }) });
		const { boards } = readConversation({ transcript: [
			{ role: "agent", tool_calls: [call("a", "s2"), call("b", "s1"), call("c", "s9")] },
			{ role: "agent", tool_results: [{ request_id: "a", result_value: "Not shown: the learner has not answered yet." }] },
			{ role: "agent", tool_calls: [call("d", "s2")] },
		] }, voiceStore.get(start.id)!.scenes);
		const visual = { tool: "draw_flow", steps: ["a", "b"] };
		assert.deepEqual(boards, [{ title: "Ciclo", markdown: "$$\nx\n$$", visual }, { title: "Fórmula", markdown: "$y$" }]);
		assert.ok(!("scenes" in await (await one.GET(new Request("http://x"), context(start.id))).json()));
	});
	it("answers the first request at once, so the phone can offer to skip it", async () => {
		const slow: VoicePlanner = ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped"))));
		const asked = Date.now();
		assert.deepEqual(await (await startVoiceSession(post({ topic: "ECC", lesson: "lesson-ffff" }), slow)).json(), { preparing: true });
		assert.ok(Date.now() - asked < 5_000);
		dropVoiceLesson("lesson-ffff");
	});
	it("starts one call when the learner skips just as the lesson is done", async () => {
		let release = () => {};
		const held = new Promise<void>(resolve => { release = resolve; });
		let tokens = 0;
		answer = async (method, path) => { if (path.startsWith("/v1/convai/conversation/token")) { tokens++; await held; } return upstream(method, path); };
		const body = { topic: "ECC", lesson: "lesson-gggg" };
		const ready = startVoiceSession(post(body), async () => written);
		for (let tries = 0; !tokens && tries < 500; tries++) await new Promise(resolve => setTimeout(resolve, 2));
		const skipped = startVoiceSession(post({ ...body, skip: true }), async () => written);
		await new Promise(resolve => setTimeout(resolve, 5));
		release();
		const [first, second] = await Promise.all([ready, skipped].map(async response => await (await response).json() as { id: string }));
		assert.equal(first!.id, second!.id);
		assert.equal(tokens, 1);
		// Trying again after a call that could not connect is another one.
		assert.notEqual((await (await startVoiceSession(post(body), async () => written)).json() as { id: string }).id, first!.id);
	});
	it("takes the boards of the recap from the phone, which knows what was seen", async () => {
		const seen = [{ title: "Ciclo", markdown: "", visual: { tool: "draw_flow", steps: ["a", "b"] } }];
		const start = async () => (await (await startVoiceSession(post({ topic: "ECC" }))).json() as { id: string }).id;
		const id = await start();
		const response = await one.POST(post({ ended: true, boards: [...seen, { title: "Vacía" }, 3, { title: "x", visual: { tool: 1 } }] }), context(id));
		assert.ok(!("shown" in await response.json()));
		assert.deepEqual(voiceStore.get(id)!.shown, seen);
		// Told after the recap was read, it still corrects it.
		voiceStore.update(id, () => ({ status: "done", boards: [], shown: undefined }));
		assert.deepEqual((await (await one.POST(post({ ended: true, boards: seen }), context(id))).json() as { boards: unknown }).boards, seen);
		assert.equal((await (await one.POST(post({ ended: true, boards: "no" }), context(id))).json() as { boards: unknown[] }).boards.length, 1);
	});
	it("is not prepared when no minutes are left", async () => {
		let asked = 0;
		const planner: VoicePlanner = async () => { asked++; return written; };
		const refused = { status: 401, body: { detail: { code: "quota_exceeded", message: "You have 0 credits remaining." } } };
		const account = (extra: object) => { answer = (method, path) => path.startsWith("/v1/text-to-speech/") ? refused : path === "/v1/user/subscription" ? { body: { character_count: 30_000, character_limit: 30_000, next_character_count_reset_unix: 1_800_000_000, ...extra } } : upstream(method, path); };
		account({});
		const response = await startVoiceSession(post({ topic: "ECC", lesson: "lesson-eeee" }), planner);
		assert.equal(response.status, 402);
		assert.match((await response.json() as { error: string }).error, /minutes have run out\. They come back on January \d+, or sooner with a top-up on ElevenLabs\./);
		assert.equal(asked, 0);
		account({ character_count: 29_000 });
		assert.equal((await startVoiceSession(post({ topic: "ECC", lesson: "lesson-eeee" }), planner)).status, 200);
		assert.equal(asked, 1);
	});
	it("is prepared with a spent plan and a prepaid top-up, or when only the call can tell", async () => {
		let letter: { status?: number; body: unknown } = { body: {} };
		answer = (method, path) => path.startsWith("/v1/text-to-speech/") ? letter
			: path === "/v1/user/subscription" ? { body: { character_count: 30_000, character_limit: 30_000 } } : upstream(method, path);
		assert.equal((await startVoiceSession(post({ topic: "ECC", lesson: "lesson-hhhh" }), async () => written)).status, 200);
		// A key without the permission to speak says nothing about the minutes.
		letter = { status: 401, body: { detail: { status: "missing_permissions" } } };
		assert.equal((await startVoiceSession(post({ topic: "ECC", lesson: "lesson-iiii" }), async () => written)).status, 200);
	});
	it("can be skipped, and refuses a bad name", async () => {
		let stopped = false;
		const slow: VoicePlanner = ({ signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => { stopped = true; reject(new Error("stopped")); }));
		const waiting = startVoiceSession(post({ topic: "ECC", lesson: "lesson-dddd" }), slow);
		await new Promise(resolve => setTimeout(resolve, 5));
		const response = await startVoiceSession(post({ topic: "ECC", lesson: "lesson-dddd", skip: true }), slow);
		assert.match((await response.json() as { variables: Record<string, string> }).variables.plan!, /^No hay plan/);
		assert.ok(stopped);
		assert.deepEqual(await (await waiting).json(), { preparing: true }, "the request left behind starts no second call");
		assert.equal((await startVoiceSession(post({ topic: "ECC", lesson: "a b" }))).status, 400);
	});
	it("never logs what a provider says", async () => {
		const warn = console.warn, said: string[] = [];
		console.warn = (line: string) => { said.push(line); };
		try { await start(async () => { throw new Error("400: private lesson"); }); }
		finally { console.warn = warn; }
		assert.doesNotMatch(said.join(), /private/);
	});
	it("answers before the gateway gives up, however slow ElevenLabs is", async () => {
		const quick = globalThis.fetch;
		globalThis.fetch = () => new Promise(resolve => setTimeout(() => resolve(Response.json({ agent_id: "a", token: "t" })), 60));
		const response = await startVoiceSession(post({ topic: "ECC" }), undefined, 20);
		assert.equal(response.status, 504);
		await new Promise(resolve => setTimeout(resolve, 300));
		globalThis.fetch = quick;
	});
	it("fits inside what the gateway and the phone wait", () => {
		const read = (file: string, pattern: RegExp) => Number(readFileSync(join(process.cwd(), file), "utf8").match(pattern)![1]!.replace("_", ""));
		const gateway = read("electron/mobile/gateway.cjs", /controller\.abort\(\), ([\d_]+)\)/);
		assert.ok(PLAN_WAIT_MS < gateway && gateway < read("mobile/src/lib/transport.ts", /\? (\d+) : 20000/));
	});
});
