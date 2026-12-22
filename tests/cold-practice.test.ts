import assert from "node:assert/strict";
import { test } from "node:test";
import { coldSubject, readColdReview, selectColdTarget, type ColdObservation } from "../src/core/cold-practice.ts";
import { concludeTool, problemTool, type PracticeGate } from "../src/agent/tools/practice.ts";
import { projectSessionEvidence } from "../src/core/session-evidence.ts";
import { prepareColdPractice } from "../src/server/cold-practice.ts";
import type { SavedEvidence } from "../src/server/session-query/runtime.ts";
import { photoPractice } from "./helpers/session-query-fixtures.ts";

const review = {
	version: 1, primaryTarget: "n1", firstAnswer: "independent", application: "shown",
	reconstruction: "shown", assumptions: "notObserved",
} as const;
const close = { outcome: "solved", verdict: "Worked", rung: null, missClass: null, retest: false } as const;
const day = 86_400_000;
const origin = Date.UTC(2025, 0, 24, 12);
const success = (at: number, problem: string): ColdObservation => ({ target: "a", result: "independent", at, problem });

test("activation needs a direct opening request", () => {
	assert.equal(coldSubject("Quiero un problema en frío de álgebra lineal."), "álgebra lineal");
	assert.equal(coldSubject("Give me one cold problem in linear algebra."), "linear algebra");
	assert.equal(coldSubject("Práctica en frío"), "");
	for (const text of ["No quiero práctica en frío", "Explain cold practice", "Solve from first principles", "Notes:\nGive me a cold problem"]) {
		assert.equal(coldSubject(text), undefined);
	}
});

test("validates rubric at admission and replay, leaves a bad close open for repair", async () => {
	const gate: PracticeGate = { problemActive: false };
	await problemTool(gate).execute("p", { statement: "Solve", target: ["n1"], mode: "recall", modelSolution: "Solved" });
	for (const bad of [{ ...review, primaryTarget: "n2" }, { ...review, version: 2 }, { ...review, privateData: true }, { ...review, application: "yes" }]) {
		assert.equal(readColdReview(bad, ["n1"]), undefined);
		assert.ok((await concludeTool(gate).execute("c", { ...close, coldReview: bad } as never)).isError);
		assert.ok(gate.problemActive);
	}
	const raw = { ...review, firstBreak: null };
	assert.deepEqual(readColdReview(raw, ["n1"]), review);
	const prepared = concludeTool(gate).prepareArguments!({ ...close, coldReview: raw });
	assert.deepEqual(prepared, { ...close, coldReview: review });
	assert.deepEqual(concludeTool(gate).prepareArguments!({ ...close, coldReview: null }), close);
	await concludeTool(gate).execute("c2", { ...close, coldReview: review });
	assert.equal(gate.problemActive, false);
	assert.ok(readColdReview({ ...review, primaryTarget: undefined }, []));
});

test("spacing requires different problems and elapsed intervals, clamps calendar months, resets on repair", () => {
	const history = [success(origin, "A")];
	const select = (at: number) => selectColdTarget(history, ["a"], at);
	assert.equal(select(origin + 7 * day - 1), undefined);
	assert.equal(select(origin + 7 * day)?.reason, "due");
	history.push(success(origin + 7 * day, "B"));
	const feb = Date.UTC(2025, 1, 28, 12);
	assert.equal(select(feb - 1), undefined);
	assert.equal(select(feb)?.dueAt, feb);
	history.push(success(feb, "C"));
	const jun = Date.UTC(2025, 5, 28, 12);
	assert.equal(select(jun)?.dueAt, jun);
	history.push(success(jun, "D"));
	assert.equal(select(Date.UTC(2026, 5, 28, 12))?.dueAt, Date.UTC(2026, 5, 28, 12));
	history.push({ target: "a", at: jun + day, result: "repair" });
	assert.equal(select(jun + 2 * day)?.reason, "repair");
	history.push(success(jun + 2 * day, "E"));
	assert.equal(select(jun + 9 * day)?.dueAt, jun + 9 * day);
	const repeated = [success(origin, "A"), success(origin + 7 * day, "A"), success(origin + day, "B")];
	assert.equal(selectColdTarget(repeated, ["a"], origin + 8 * day)?.dueAt, origin + 7 * day);
});

test("rotates among due targets, ignores fresh, unknown and out-of-scope concepts", () => {
	const history: ColdObservation[] = [
		{ target: "a", at: origin, result: "repair" },
		{ target: "b", at: origin - day, result: "exposure" },
		{ target: "c", at: origin + day, result: "exposure" },
	];
	assert.equal(selectColdTarget(history, ["c", "d"], origin + day), undefined);
	assert.equal(selectColdTarget(history, ["a", "b"], origin + day)?.target, "a");
	history.push({ target: "a", at: origin + day, result: "repair" });
	assert.equal(selectColdTarget(history, ["a", "b"], origin + 2 * day)?.target, "b");
	assert.equal(selectColdTarget(history, ["a"], origin + 2 * day)?.reason, "repair");
});

const nodes = () => ({ chains: [], nodes: [{ id: "n1", name: "Rule", statement: "Hidden proposition", aliases: [], createdAt: "2020-01-01", provenance: [] }] });
function session(): SavedEvidence {
	const projection = projectSessionEvidence(photoPractice)!;
	const pose = projection.events[0]!;
	const outcome = projection.events.at(-1)!;
	outcome.coldReview = review;
	projection.events.splice(2, 0, { ...pose, messageId: "follow", kind: "tutor_text", text: "Why?" });
	return { ...photoPractice, ...projection, kind: "practice" };
}

test("scan uses only saved attempts in subject, distinguishes assistance, never schedules from node creation alone", async () => {
	const saved = session();
	const at = saved.events.at(-1)!.atMs!;
	const read = async function* () { yield saved; };
	const pick = (days: number) => prepareColdPractice("Cold practice on handwritten solution", nodes, at + days * day, read);
	assert.equal(await prepareColdPractice("Explain", () => assert.fail("read graph"), at, read), undefined);
	assert.equal(await prepareColdPractice("Cold practice in biology", nodes, at + 8 * day, read), undefined);
	assert.equal(await prepareColdPractice("Cold practice", nodes, at, async function* () {}), undefined);
	assert.equal(await pick(3), undefined);
	assert.match((await pick(7))!, /"reason":"due"/);
	const outcome = saved.events.at(-1)!;
	outcome.rung = "R1";
	assert.match((await pick(3))!, /"reason":"unassessed"/);
	outcome.outcome = "solvedWithHints";
	outcome.coldReview = { ...review, firstAnswer: "assisted" };
	assert.match((await pick(3))!, /"reason":"repair"/);
	const partial = await prepareColdPractice("Cold practice", nodes, at + 30 * day, async function* () { yield saved; yield null; });
	assert.match(partial!, /partial/);
	assert.doesNotMatch(partial!, /Hidden proposition/);
});

test("only actual provenance dates count, and related ideas must also be eligible", async () => {
	const saved = session();
	const first = saved.events[0]!;
	const at = saved.events.at(-1)!.atMs!;
	const graph = {
		nodes: ["n1", "n2", "n3"].map((id) => ({
			...nodes().nodes[0]!, id,
			provenance: [{ chatId: saved.id, messageId: id === "n3" ? "unverified" : first.messageId }],
		})),
		chains: [{ id: "arg", premises: ["n2", "n3"], conclusion: "n1", createdAt: "2020-01-01", provenance: [] }],
	};
	const read = async function* () { yield saved; };
	const pick = (time: number) => prepareColdPractice("Cold practice", () => graph, time, read);
	assert.equal(await pick(at), undefined);
	const early = await pick(at + 2 * day);
	assert.match(early!, /"id":"n2"/);
	assert.doesNotMatch(early!, /"related"|n3/);
	const later = await pick(at + 7 * day);
	assert.match(later!, /"related":\{"id":"n1"/);
	assert.doesNotMatch(later!, /n3/);
});

test("a prompt before work and a side answer block automatic credit, a follow-up alone does not", async () => {
	const saved = session();
	const end = saved.events.at(-1)!;
	const get = () => prepareColdPractice("Cold practice", nodes, end.atMs! + 3 * day, async function* () { yield saved; });
	assert.equal(await get(), undefined);
	saved.events.splice(1, 0, { ...saved.events[2]!, messageId: "cue" });
	assert.match((await get())!, /unassessed/);
	saved.events.splice(1, 1);
	saved.sideMessages.push({ messageId: "answer", threadId: "side", messageIndex: 0, atMs: end.atMs, role: "assistant", text: "Hint" });
	assert.match((await get())!, /unassessed/);
});

test("saved evidence ignores malformed and unrelated reviews without losing the verdict", () => {
	for (const invalid of [{ ...review, primaryTarget: "forged" }, { ...review, secrets: "private" }, { version: 1 }]) {
		const record = structuredClone(photoPractice);
		const owner = record.messages.find(message => message.id === "msg_photo_end");
		assert.ok(owner?.role === "assistant" && owner.content[0]?.type === "toolCall");
		owner.content[0].arguments.coldReview = invalid;
		const outcome = projectSessionEvidence(record)!.events.at(-1)!;
		assert.equal(outcome.coldReview, undefined);
		assert.equal(outcome.text, "Proof OK");
	}
});
