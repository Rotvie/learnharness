import assert from "node:assert/strict";
import test from "node:test";
import {
  closeDrafts,
  draftClosed,
  draftKey,
  draftsOf,
  forgetImages,
  rememberImage,
  shownImage,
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
