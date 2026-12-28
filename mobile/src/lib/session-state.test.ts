import test from "node:test";
import assert from "node:assert/strict";
import {
  appendDictation,
  continueTarget,
  dayLabel,
  draftAfterSend,
  entryMeta,
  filterSessions,
  toggleValue,
  voiceEntry,
} from "./session-state";
import type { SessionSummary } from "./contracts";
const sessions: SessionSummary[] = [
  {
    id: "1",
    title: "Greek reading",
    kind: "teach",
    updatedAt: "2026-12-01",
    busy: false,
  },
  {
    id: "2",
    title: "Greek verbs",
    kind: "practice",
    updatedAt: "2026-12-02",
    busy: true,
  },
  {
    id: "3",
    title: "Probability",
    kind: "teach",
    updatedAt: "2026-12-03",
    busy: false,
  },
];
test("search and kind filters intersect, keeping newest sessions first", () => {
  assert.deepEqual(
    filterSessions(sessions, "all", " GREEK ").map((s) => s.id),
    ["2", "1"],
  );
  assert.deepEqual(
    filterSessions(sessions, "teach", "Greek").map((s) => s.id),
    ["1"],
  );
  assert.deepEqual(
    sessions.map((s) => s.id),
    ["1", "2", "3"],
  );
});
test("single and multiple answer selection retain exact option values", () => {
  assert.deepEqual(toggleValue(["one"], "two", false), ["two"]);
  assert.deepEqual(toggleValue(["one"], "one", false), ["one"]);
  assert.deepEqual(toggleValue(["one"], "two", true), ["one", "two"]);
  assert.deepEqual(toggleValue(["one", "two"], "one", true), ["two"]);
});
test("acknowledging a sent draft does not erase edits made while awaiting the computer", () => {
  assert.equal(draftAfterSend("question", "question"), "");
  assert.equal(
    draftAfterSend("question, and another thought", "question"),
    "question, and another thought",
  );
  assert.equal(
    appendDictation("Typed introduction. ", "Spoken thought."),
    "Typed introduction. Spoken thought.",
  );
  assert.equal(appendDictation("", " Hello "), "Hello");
});

const talk = voiceEntry({
  id: "voice_1",
  topic: "Greek accents",
  startedAt: "2026-12-02T12:00:00.000Z",
  status: "done",
  seconds: 850,
});
test("spoken conversations share the list, its search and its order", () => {
  assert.deepEqual(
    filterSessions([...sessions, talk], "all", "greek").map((s) => s.id),
    ["voice_1", "2", "1"],
  );
  assert.deepEqual(
    filterSessions([...sessions, talk], "voice", "").map((s) => s.id),
    ["voice_1"],
  );
});
test("Continue reopens the latest session that waits, never one at work", () => {
  assert.equal(continueTarget(sessions), null);
  const [first, busy, last] = sessions;
  assert.equal(
    continueTarget([
      { ...first, pendingProblem: true },
      { ...busy, pendingQuestion: true },
      last,
    ])?.id,
    "1",
  );
});
test("a row says what it is and when", () => {
  const now = new Date(2026, 11, 3, 1);
  assert.equal(dayLabel(new Date(2026, 11, 3), now), "Today");
  assert.equal(dayLabel(new Date(2026, 11, 2, 23), now), "Yesterday");
  assert.equal(dayLabel(new Date(2025, 11, 2), now), "Dec 2, 2025");
  const at = new Date(2026, 11, 1, 12).toISOString();
  const row = { ...sessions[0], updatedAt: at };
  assert.deepEqual(entryMeta(row, now), {
    text: "Teaching · Dec 1",
    waiting: false,
  });
  assert.deepEqual(entryMeta({ ...row, pendingQuestion: true }, now), {
    text: "Waiting for your answer · Dec 1",
    waiting: true,
  });
  assert.equal(
    entryMeta({ ...talk, updatedAt: at }, now).text,
    "Voice · 14 min · Dec 1",
  );
});
