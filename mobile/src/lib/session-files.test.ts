import assert from "node:assert/strict";
import test from "node:test";
import type { PendingQuestion } from "./contracts";
import {
  closeDrafts,
  draftClosed,
  draftKey,
  draftsOf,
  forgetImages,
  questionScope,
  rememberImage,
  shownImage,
  staleAnswers,
} from "./session-files";

test("a deleted session takes its own drafts and no others", () => {
  const own = [draftKey("mac.chat_1"), draftKey("mac.chat_1.question.q.m")];
  const others = [
    draftKey("mac.chat_10"),
    draftKey("other.chat_1"),
    "learnharness.voice.language",
  ];
  assert.deepEqual(draftsOf([...others, ...own], "mac.chat_1"), own);
});

test("a draft write still waiting cannot come back after a deletion", () => {
  const key = draftKey("mac.chat_2.question.q.m");
  assert.equal(draftClosed(key), false);
  closeDrafts("mac.chat_2");
  assert.equal(draftClosed(key), true);
  assert.equal(draftClosed(draftKey("mac.chat_20")), false);
});

test("a deleted session takes its images, even one still loading", () => {
  rememberImage("a", "k", "one");
  rememberImage("b", "k", "two");
  forgetImages("a");
  rememberImage("a", "late", "three");
  assert.equal(shownImage("a", "k"), null);
  assert.equal(shownImage("a", "late"), null);
  assert.equal(shownImage("b", "k"), "two");
});

test("only the last images are kept", () => {
  for (let i = 0; i < 13; i++) rememberImage("c", String(i), "uri");
  assert.equal(shownImage("c", "0"), null);
  assert.equal(shownImage("c", "12"), "uri");
});
test("only the question still waiting keeps its unsent answer", () => {
  const question = (toolCallId: string) =>
    ({ toolCallId, occurrence: { messageId: "m" } }) as PendingQuestion;
  const waiting = draftKey(questionScope("mac.chat_1", question("q2")));
  const kept = [
    draftKey("mac.chat_1"),
    draftKey("mac.chat_1.photos"),
    waiting,
    `${waiting}.choice`,
    `${waiting}.photos`,
    draftKey("mac.chat_10.question.q1.m"),
  ];
  const old = [
    draftKey("mac.chat_1.question.q1.m"),
    draftKey("mac.chat_1.question.q1.m.photos"),
  ];
  const keys = [...old, ...kept];
  assert.deepEqual(staleAnswers(keys, "mac.chat_1", question("q2")), old);
  assert.equal(staleAnswers(keys, "mac.chat_1", null).length, 5);
});
