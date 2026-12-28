import React, { act } from "react";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { createRoot } from "react-dom/client";
import { ContinueSession, continueTarget, useContinueTarget } from "../components/continue-session.tsx";
import { ServerEventsProvider, type NotifySource } from "../components/server-events.tsx";
import type { ChatListItem } from "../src/core/index.ts";

(globalThis as Record<string, unknown>).React = React;

const chat = (id: string, day: number, over: Partial<ChatListItem> = {}): ChatListItem => ({
	id, title: id, kind: "teach", createdAt: "2026-12-01T00:00:00Z", updatedAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`,
	messageCount: 1, phase: "teach", pendingQuestion: false, pendingProblem: false, busy: false, compacting: false, ...over,
});

describe("continueTarget", () => {
	it("is the most recent session waiting on the learner, whatever the list order", () => {
		const chats = [
			chat("old", 2, { pendingQuestion: true }), chat("problem", 9, { kind: "practice", pendingProblem: true }),
			chat("idle", 20), chat("question", 5, { pendingQuestion: true }),
		];
		assert.equal(continueTarget(chats)?.id, "problem");
	});
	it("skips sessions at work, and is null when nothing waits", () => {
		assert.equal(continueTarget([chat("busy", 9, { pendingQuestion: true, busy: true }), chat("compacting", 8, { pendingQuestion: true, compacting: true })]), null);
		assert.equal(continueTarget([chat("idle", 3)]), null);
		assert.equal(continueTarget([]), null);
	});
});

describe("Home's live Continue", () => {
	it("follows server events: busy hides it, a new question returns it, an answered one removes it", async (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const dom = parseHTML("<html><body><div id='root'></div></body></html>");
		const globals: Record<string, unknown> = { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
		const before = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
		for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
		let chats = [chat("Calculus", 9, { pendingQuestion: true })];
		let reads = 0;
		t.mock.method(globalThis, "fetch", async () => { reads++; return Response.json({ chats }); });
		const handlers = new Map<string, (raw: string) => void>();
		let resync = () => {};
		const source: NotifySource = { onEvent: (name, cb) => { handlers.set(name, cb); }, onOpen: (cb) => { resync = cb; }, close() {} };
		const opened: string[] = [];
		const Probe = () => { const target = useContinueTarget(); return target && <ContinueSession chat={target} onOpen={() => opened.push(target.id)} />; };
		const text = () => dom.document.querySelector("button span")?.textContent ?? null;
		const fire = async (name: string) => {
			await act(async () => handlers.get(name)!(JSON.stringify({ chatId: "x" })));
			await act(async () => t.mock.timers.tick(250));
		};
		const root = createRoot(dom.document.querySelector("#root")!);
		try {
			await act(async () => root.render(<ServerEventsProvider connect={() => source}><Probe /></ServerEventsProvider>));
			assert.equal(text(), "Continue Calculus");
			for (const [event, over, expected] of [
				["turn-started", { pendingQuestion: true, busy: true }, null],
				["turn-settled", { pendingQuestion: true }, "Continue Calculus"],
				["compaction-changed", { pendingQuestion: true, compacting: true }, null],
				["chats-changed", { pendingQuestion: true }, "Continue Calculus"],
				["turn-settled", {}, null],
			] as const) {
				chats = [chat("Calculus", 9, over)];
				await fire(event);
				assert.equal(text(), expected, event);
			}
			chats = [chat("Calculus", 9, { pendingQuestion: true })];
			const settled = reads;
			await act(async () => resync());
			assert.equal(reads, settled + 1, "resync reads at once");
			assert.equal(text(), "Continue Calculus");
		} finally {
			await act(async () => root.unmount());
			for (const [key, descriptor] of before) {
				if (descriptor) Object.defineProperty(globalThis, key, descriptor);
				else delete (globalThis as Record<string, unknown>)[key];
			}
		}
	});
});
