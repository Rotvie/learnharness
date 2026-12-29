import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { LhMessage } from "../src/core/native-messages.ts";

const temporary = mkdtempSync(join(tmpdir(), "lh-mobile-routes-"));
process.env.LH_DATA_DIR = join(temporary, "data");
process.env.LH_AUTH_FILE = join(temporary, "auth.json");
const collection = await import("../app/api/mobile/chats/route.ts");
const session = await import("../app/api/mobile/chats/[id]/route.ts");
const { stores } = await import("../src/server/stores.ts");
const { registerTurn, unregisterTurn, runningTurn } = await import("../src/server/turn-runs.ts");
const { beginTurn, endTurn } = await import("../src/server/turn-liveness.ts");
const { submitMobileSession } = await import("../src/server/mobile-sessions.ts");
const { handleChatInput } = await import("../src/server/chat-handler.ts");
const { createTeacherAgent } = await import("../src/agent/teacher-agent.ts");
after(() => rmSync(temporary, { recursive: true, force: true }));
const request = (body: unknown) => new Request("http://localhost/api/mobile/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
async function create(kind: "teach" | "practice" = "teach") {
	const response = await collection.POST(request({ title: "Mobile test", kind }));
	assert.equal(response.status, 200);
	return await response.json() as { id: string; title: string };
}

describe("mobile routes against isolated real stores and turn registry", () => {
	it("creates both kinds and lists only the mobile summary", async () => {
		const teaching = await create();
		const practice = await create("practice");
		const body = await (await collection.GET()).json();
		assert.equal(body.chats.find((chat: { id: string }) => chat.id === teaching.id).kind, "teach");
		assert.equal(body.chats.find((chat: { id: string }) => chat.id === practice.id).kind, "practice");
		assert.ok(body.chats.every((chat: Record<string, unknown>) => !("settings" in chat) && !("messages" in chat)));
		const read = await session.GET(new Request("http://localhost/"), context(teaching.id));
		assert.equal(read.status, 200);
		assert.equal(read.headers.get("cache-control"), "no-store");
		assert.deepEqual((await read.json()).messages, []);
	});
	it("preserves the desktop strong-model birth stamp", async () => {
		stores.settingsStore.writeSettings({ version: 1, models: { strong: { model: { provider: "openrouter", id: "test/model" }, thinkingLevel: "low" } } });
		const chat = await create();
		assert.deepEqual(stores.chatStore.getChat(chat.id)?.settings, { model: { provider: "openrouter", id: "test/model" }, thinkingLevel: "low" });
		stores.settingsStore.writeSettings({ version: 1 });
	});
	it("uses the existing model gate for actual send without starting a second engine", async () => {
		const chat = await create();
		const response = await session.POST(request({ type: "text", text: "Teach me calculus" }), context(chat.id));
		assert.equal(response.status, 503);
		assert.match(JSON.stringify(await response.json()), /models_not_configured|models-not-configured|models.*configured/i);
	});
	it("acknowledges successful text and quiz-answer turns as JSON while the native loop persists replies", async () => {
		const previousKey = process.env.OPENROUTER_API_KEY;
		process.env.OPENROUTER_API_KEY = "fixture-key-no-network";
		const chat = await create();
		stores.chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
		const faux = createFauxCore({});
		faux.setResponses([
			() => fauxAssistantMessage([fauxToolCall("quiz", { type: "check", nodeId: "planet-order", question: "Closest planet?", options: [{ label: "Venus", value: "venus" }, { label: "Mercury", value: "mercury" }], correctAnswer: "mercury", explanation: "Mercury is closest." }, { id: "livequiz" })], { stopReason: "toolUse" }),
			() => fauxAssistantMessage([fauxText("Correct — Mercury is closest to the Sun.")]),
		]);
		const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
		const run: Parameters<typeof submitMobileSession>[3] = (id, input) => handleChatInput(id, input, opts => createTeacherAgent(undefined, { engine, messages: opts.messages }));
		async function send(body: unknown) {
			const ack = await submitMobileSession(chat.id, request(body), async () => { throw new Error("Unexpected dismissal"); }, run);
			assert.equal(ack.status, 200, await ack.clone().text());
			assert.match(ack.headers.get("content-type") ?? "", /application\/json/);
			assert.deepEqual(await ack.json(), { ok: true });
			const active = runningTurn(chat.id);
			if (active) await new Response(active.subscribe()).text();
			return await (await session.GET(new Request("http://localhost/"), context(chat.id))).json();
		}
		try {
			const question = await send({ type: "text", text: "Teach me the planets" });
			assert.equal(question.pendingQuestion.toolCallId, "livequiz");
			assert.equal(question.busy, false);
			const answered = await send({ type: "answer", toolCallId: "livequiz", occurrence: question.pendingQuestion.occurrence, values: ["mercury"] });
			assert.equal(answered.pendingQuestion, null);
			assert.equal(answered.busy, false);
			assert.ok(JSON.stringify(answered.messages).includes("Correct — Mercury is closest to the Sun."));
			assert.ok(answered.messages.flatMap((message: { parts: { type: string; correct?: boolean }[] }) => message.parts).some((part: { type: string; correct?: boolean }) => part.type === "question-result" && part.correct === true));
		} finally {
			if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = previousKey;
		}
	});
	it("dismisses an active native question through the desktop handler", async () => {
		const chat = await create();
		stores.chatStore.saveMessages(chat.id, [{ ...fauxAssistantMessage([fauxToolCall("ask_user_question", { question: "What would you like to learn?" }, { id: "ask1" })], { stopReason: "toolUse" }), id: "assistant1" } as LhMessage]);
		const before = await (await session.GET(new Request("http://localhost/"), context(chat.id))).json();
		assert.equal(before.pendingQuestion.toolCallId, "ask1");
		const response = await session.POST(request({ type: "dismiss", toolCallId: "ask1", occurrence: before.pendingQuestion.occurrence }), context(chat.id));
		assert.equal(response.status, 200);
		const after = await (await session.GET(new Request("http://localhost/"), context(chat.id))).json();
		assert.equal(after.pendingQuestion, null);
		assert.equal(after.busy, false);
		assert.ok(after.messages.flatMap((message: { parts: { type: string; answer?: string }[] }) => message.parts).some((part: { answer?: string }) => part.answer === "Skipped"));
	});
	it("aborts only the selected session's existing turn", async () => {
		const chat = await create();
		let aborted = false;
		registerTurn(chat.id, { abort() { aborted = true; }, subscribe() { return new ReadableStream(); } });
		try {
			const response = await session.POST(request({ type: "stop" }), context(chat.id));
			assert.equal(response.status, 200);
			assert.equal(aborted, true);
		} finally { unregisterTurn(chat.id); }
		assert.equal((await session.POST(request({ type: "stop" }), context(chat.id))).status, 409);
	});
	it("deletes a session for good, keeps its graph contribution, and can be repeated", async () => {
		const remove = (id: string) => session.DELETE(new Request("http://localhost/?mode=purge", { method: "DELETE" }), context(id));
		const chat = await create(), other = await create("practice");
		stores.graphStore.appendNode({ id: "limits", name: "limits", statement: "limits statement", aliases: [], createdAt: "2026-10-30", provenance: [{ chatId: chat.id, messageId: "m" }] });
		assert.deepEqual(await (await remove(chat.id)).json(), { ok: true });
		assert.equal(stores.chatStore.getChat(chat.id), null);
		assert.ok(stores.chatStore.getChat(other.id));
		assert.deepEqual(stores.graphStore.readNodes().map(node => node.id), ["limits"], "even when a purge is asked for");
		assert.equal((await remove(chat.id)).status, 200);
	});
	it("refuses to delete a session that is answering or cannot be read", async () => {
		const chat = await create();
		const remove = () => session.DELETE(new Request("http://localhost/", { method: "DELETE" }), context(chat.id));
		beginTurn(chat.id);
		const busy = await remove();
		assert.equal(busy.status, 409);
		assert.match((await busy.json()).error, /try again when it finishes/);
		assert.ok(stores.chatStore.getChat(chat.id));
		endTurn(chat.id);
		const file = join(process.env.LH_DATA_DIR!, "chats", `${chat.id}.json`);
		writeFileSync(file, "not json");
		assert.equal((await remove()).status, 500);
		assert.ok(existsSync(file));
	});
	it("rejects malformed creation, unknown sessions and unlisted actions", async () => {
		assert.equal((await collection.POST(request({ kind: "administrator" }))).status, 400);
		assert.equal((await session.GET(new Request("http://localhost/"), context("missing"))).status, 404);
		const chat = await create();
		assert.equal((await session.POST(request({ type: "set-key", secret: "never-store" }), context(chat.id))).status, 400);
	});
});
