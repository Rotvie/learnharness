import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall, getCurrentSystemPrompt } from "@earendil-works/pi-ai";
import { photoPractice } from "./helpers/session-query-fixtures.ts";
import type { TurnInput } from "../src/core/input-events.ts";

const root = await mkdtemp(path.join(tmpdir(), "lh-cold-review-"));
process.env.LH_DATA_DIR = root;
process.env.OPENROUTER_API_KEY = "fixture-presence-only";
const { chatStore } = await import("../src/store/chats.ts");
const { graphStore } = await import("../src/store/graph.ts");
const { writeSettings } = await import("../src/store/settings.ts");
const { createPracticeAgent } = await import("../src/agent/teacher-agent.ts");
const { querySavedSessions } = await import("../src/server/session-query/evidence.ts");
const { handleChatInput } = await import("../src/server/chat-handler.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { projectMobileSession } = await import("../src/server/mobile-session-view.ts");
const { prepareColdPractice } = await import("../src/server/cold-practice.ts");
const { projectSessionEvidence } = await import("../src/core/session-evidence.ts");
test.after(() => rm(root, { recursive: true, force: true }));

const coldReview = {
	version: 1, primaryTarget: "n1", firstAnswer: "independent", application: "shown",
	reconstruction: "shown", assumptions: "notObserved",
};
const opening = "Quiero un problema en frío de álgebra lineal.";
const node = { id: "n1", name: "Álgebra lineal", statement: "SECRET_PROJECTION", aliases: [], provenance: [], createdAt: photoPractice.createdAt };

function practice() {
	const chat = chatStore.createChat("Practice", "practice");
	chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
	const faux = createFauxCore({});
	const prompts: string[] = [];
	async function send(input: TurnInput) {
		const response = await handleChatInput(chat.id, input, opts => {
			const agent = createPracticeAgent({ chatId: chat.id, chatStore, graphNodes: () => graphStore.readNodes() },
				{ ...opts, engine: { model: faux.getModel(), streamFn: faux.streamSimple } });
			prompts.push(agent.state.systemPrompt);
			return agent;
		});
		if (!response.ok) assert.fail(await response.text());
		const turn = runningTurn(chat.id);
		if (turn) await new Response(turn.subscribe()).text();
	}
	return { chat, send, faux, prompts, saved: () => chatStore.getChat(chat.id)! };
}

test("private opening on desktop, mobile follow-up, stored review and later recommendation", async () => {
	writeSettings({ graph: { enabled: true } });
	const { chat, send, faux, prompts, saved } = practice();
	graphStore.appendNode(node);
	await writeFile(path.join(root, "chats", photoPractice.id + ".json"), JSON.stringify(photoPractice));
	faux.setResponses([
		context => {
			assert.match(getCurrentSystemPrompt(context.messages), /SECRET_PROJECTION/);
			return fauxAssistantMessage([fauxToolCall("problem", {
				mode: "composition", statement: "Find the closest point.", target: ["n1"], modelSolution: "SECRET_SOLUTION",
			}, { id: "pose" })], { stopReason: "toolUse" });
		},
		fauxAssistantMessage([fauxText("Why does that give the minimum?")]),
		fauxAssistantMessage([fauxToolCall("conclude", {
			outcome: "solved", rung: null, missClass: null, retest: false, verdict: "Justified.", coldReview,
		}, { id: "end" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Well justified.")]),
	]);
	await send({ type: "text", text: opening });
	assert.match(prompts[0]!, /SECRET_PROJECTION/);
	const mobile = projectMobileSession(saved());
	assert.equal(mobile.pendingProblem?.toolCallId, "pose");
	assert.doesNotMatch(JSON.stringify(mobile), /SECRET_PROJECTION|SECRET_SOLUTION|"n1"/);
	await send({ type: "thinking", text: "I projected onto the line.", problemCallId: "pose" });
	await send({ type: "thinking", text: "Each displacement adds squared length.", problemCallId: "pose" });
	assert.equal(prompts.length, 3);
	assert.ok(prompts.slice(1).every(prompt => !prompt.includes("SECRET_PROJECTION")));
	assert.doesNotMatch(JSON.stringify(saved()), /SECRET_PROJECTION/);
	const outcome = projectSessionEvidence(saved())!.events.find(row => row.kind === "outcome")!;
	assert.deepEqual(outcome.coldReview, coldReview);
	const result = await querySavedSessions("SELECT session_id,cold_review_json FROM events WHERE kind='outcome'");
	assert.deepEqual(JSON.parse(result.rows.find(row => row[0] === chat.id)![1] as string), coldReview);
	assert.equal(result.rows.find(row => row[0] === photoPractice.id)![1], null);
	const read = () => ({ nodes: graphStore.readNodes(), chains: [] });
	assert.equal(await prepareColdPractice(opening, read, outcome.atMs! + 6 * 86400000), undefined);
	assert.match((await prepareColdPractice(opening, read, outcome.atMs! + 7 * 86400000))!, /"reason":"due"/);
});

test("ordinary practice and both privacy switches suppress the opening suggestion", async () => {
	for (const [graph, memory, text] of [
		[false, true, opening], [true, false, opening], [true, true, "Explain algebra from first principles"],
	] as const) {
		writeSettings({ graph: { enabled: graph }, agent: { tools: { query_sessions: memory } } });
		const { send, faux, prompts } = practice();
		faux.setResponses([fauxAssistantMessage([fauxText("Practice")])]);
		await send({ type: "text", text });
		assert.doesNotMatch(prompts[0]!, /Private cold practice suggestion|SECRET_PROJECTION/);
	}
});
