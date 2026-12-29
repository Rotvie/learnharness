/** The spoken conversations in the desktop list, and their recap page. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { VoiceRow } from "../components/sidebar.tsx";
import { matchesSessionFilter, sessionFilters, type KindCatalog } from "../components/session-kind-catalog.ts";
import { voiceEntry, voiceMeta } from "../components/voice-entries.ts";
import { DeleteSessionBody, VOICE_DELETE_COPY } from "../components/delete-session-dialog.tsx";
import { VoiceRecapView } from "../components/voice-recap.tsx";
import { buildSessionTree, type VoiceRecap } from "../src/core/index.ts";

const recap = (overrides: Partial<VoiceRecap> = {}): VoiceRecap => ({
	id: "voice_12345678", topic: "PCA", chatId: null, chat: null, startedAt: "2026-12-27T21:00:00.000Z", status: "done", seconds: 1200, busy: false,
	turns: [{ role: "tutor", text: "Hola" }, { role: "learner", text: "Reduce dimensiones" }], boards: [], understood: ["Usa los eigenvectores"], unclear: ["Por qué se centra"], ...overrides,
});
const render = (value: VoiceRecap, error?: string) => renderToStaticMarkup(<VoiceRecapView recap={value} error={error} onContinue={() => {}} />);
const talk = voiceEntry({ id: "voice_12345678", topic: "PCA", startedAt: "2026-12-26T00:00:00.000Z", status: "done", seconds: 853 });

describe("voice in the session list", () => {
	it("offers its filter only once a conversation exists", () => {
		const catalog = { sessionKinds: [] } as unknown as KindCatalog;
		assert.deepEqual(sessionFilters(catalog), ["teach", "practice", "all"]);
		assert.deepEqual(sessionFilters(catalog, true), ["teach", "practice", "voice", "all"]);
		assert.ok(matchesSessionFilter("voice", "voice") && matchesSessionFilter("voice", "all"));
		assert.ok(!matchesSessionFilter("voice", "teach") && !matchesSessionFilter("teach", "voice"));
	});
	it("sorts by date among the sessions", () => {
		const sessions = [{ id: "a", title: "Old", updatedAt: "2026-12-25T00:00:00.000Z" }, talk, { id: "b", title: "New", updatedAt: "2026-12-27T00:00:00.000Z" }];
		assert.deepEqual(buildSessionTree(sessions, undefined, { query: "" }).map(node => node.type === "session" && node.session.id), ["b", talk.id, "a"]);
	});
	it("names its kind and length", () => {
		const html = renderToStaticMarkup(<VoiceRow entry={talk} active={false} onOpen={() => {}} />);
		assert.match(html, /PCA/);
		assert.match(html, /14 min/);
		assert.match(html, /aria-label="Voice conversation"/);
		assert.equal(voiceMeta({ status: "processing", seconds: 0 }), "Preparing recap");
	});
});

describe("deleting a conversation", () => {
	it("names it, says what goes and what stays, and offers no graph choice", () => {
		const html = renderToStaticMarkup(<DeleteSessionBody chat={talk} copy={VOICE_DELETE_COPY} traces={false} busy={false} failure={null} onTraces={() => {}} onClose={() => {}} onRun={() => {}} />);
		for (const text of ["PCA", "ElevenLabs", "stays", "cannot be undone", "Cancel"]) assert.ok(html.includes(text), text);
		assert.doesNotMatch(html, /checkbox/);
	});
});

describe("VoiceRecapView", () => {
	it("shows what was explained, what is open and every turn", () => {
		const html = render(recap());
		for (const text of ["20 min", "Usa los eigenvectores", "Por qué se centra", "Reduce dimensiones", "Continue by text", "in a new session"]) assert.ok(html.includes(text), text);
	});
	it("links its session, and offers the send only once", () => {
		const chat = { id: "c1", title: "Statistics" };
		assert.match(render(recap({ chatId: "c1", chat })), /href="\/chat\/c1"[\s\S]*Continue by text[\s\S]*in its session/);
		const sent = render(recap({ chatId: "c1", chat, sentAt: "2026-12-27T22:00:00.000Z" }));
		assert.match(sent, /Open session/);
		assert.doesNotMatch(sent, /voice-continue/);
		// The session it was sent to was deleted: it can go on in a new one.
		assert.match(render(recap({ chatId: "c1", sentAt: "2026-12-27T22:00:00.000Z" })), /Continue by text[\s\S]*in a new session/);
	});
	it("offers nothing to send before the recap, and shows failures", () => {
		const html = render(recap({ status: "processing", busy: true }), "Session busy");
		assert.match(html, /Preparing your recap/);
		assert.doesNotMatch(html, /voice-continue/);
		assert.match(html, /role="alert"[^>]*>Session busy/);
	});
	it("says where a drawing can be seen", () => {
		assert.match(render(recap({ boards: [{ title: "Plano", markdown: "", visual: { tool: "draw_plane" } }] })), /on your phone to see the drawing/);
	});
});
