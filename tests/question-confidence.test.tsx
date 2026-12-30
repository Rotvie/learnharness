/** A quiz answer carries only a confidence the learner chose. */
import assert from "node:assert/strict";
import { test } from "node:test";
import React, { act } from "react";
import { parseHTML } from "linkedom";
import { QuestionDock } from "../components/question-dock.tsx";
import type { QuestionAnswerData } from "../src/core";

async function dock(t: { after: (fn: () => void | Promise<void>) => void }) {
	const dom = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
	const previous = new Map<string, PropertyDescriptor | undefined>();
	for (const [key, value] of Object.entries({ React, window: dom.window, document: dom.document, Node: dom.window.Node, HTMLElement: dom.window.HTMLElement, CustomEvent: dom.window.CustomEvent, navigator: { userAgent: "", platform: "" }, IS_REACT_ACT_ENVIRONMENT: true })) {
		previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
	}
	// linkedom has no layout to scroll.
	(dom.window.HTMLElement.prototype as { scrollIntoView?: () => void }).scrollIntoView ??= () => {};
	const { createRoot } = await import("react-dom/client");
	const root = createRoot(document.getElementById("root")!);
	const sent: QuestionAnswerData[] = []; let writes = 0;
	await act(async () => root.render(<QuestionDock toolName="quiz" toolCallId="q" input={{ question: "Which?", options: [{ label: "Left", value: "left" }, { label: "Right", value: "right" }], correctAnswer: "right", explanation: "Because" }}
		expanded onExpand={() => {}} onSubmit={answer => sent.push(answer)} onWriteToTutor={() => { writes++; }} />));
	t.after(async () => {
		await act(async () => root.unmount());
		for (const [key, descriptor] of previous) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key];
	});
	const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
	return {
		sent, get, writes: () => writes,
		click: (selector: string) => act(async () => get(selector).click()),
		submit: () => act(async () => { get("form").dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); }),
		blocked: () => get('button[type="submit"]').hasAttribute("disabled"),
	};
}

test("a picked option waits for a confidence; a click at the middle chooses 50", async t => {
	const f = await dock(t);
	assert.equal(f.get('[data-testid="confidence-value"]').textContent, "—");
	assert.equal(f.get('[data-testid="confidence-slider"]').getAttribute("aria-valuetext"), "not chosen");
	await f.click('[data-kbdrow="0"]');
	assert.equal(f.blocked(), true); await f.submit(); assert.equal(f.sent.length, 0);
	assert.match(f.get('[data-testid="question-dock"]').textContent!, /choose your confidence to submit/);
	await f.click('[data-testid="confidence-slider"]');
	assert.equal(f.get('[data-testid="confidence-value"]').textContent, "50%");
	assert.equal(f.blocked(), false); await f.submit();
	assert.equal(f.sent[0]!.confidence, 50);
});

test("“I don't know” needs no confidence and sends none", async t => {
	const f = await dock(t);
	await f.click('[data-kbdrow="2"]');
	assert.equal(f.blocked(), false); await f.submit();
	assert.equal(f.sent[0]!.dontKnow, true); assert.equal("confidence" in f.sent[0]!, false);
});

test("writing to the tutor never submits the question", async t => {
	const f = await dock(t);
	await f.click('[data-testid="write-to-tutor"]');
	assert.equal(f.writes(), 1); assert.equal(f.sent.length, 0);
});
