import assert from "node:assert/strict";
import { test } from "node:test";
import { newCaptions } from "./captions";
import { catalogue, openScene, readScenes } from "./lesson";
import { emptyCall, liveCall, seenBoards, type LiveEvent } from "./voice";

const image = (matrix: number[], title = "Círculo") => ({
  title,
  shapes: [{ kind: "image", matrix }],
  latex: "\\frac{{a}}{b}",
});
const raw = [
  {
    id: "s1",
    tool: "draw_plane",
    args: image([1, 0, 0, 1]),
    shows: "El círculo.",
    ask: "¿Qué forma sale?",
  },
  {
    id: "s2",
    tool: "draw_plane",
    args: image([2, 2, -1, 1], "Elipse"),
    shows: "La elipse.",
    after: "s1",
  },
  {
    id: "s3",
    tool: "show_on_screen",
    args: { title: "Fórmula", markdown: "$x$", with_drawing: true },
    shows: "La fórmula.",
  },
];

test("a scene that cannot be drawn goes with the ones that answer it", () => {
  assert.deepEqual(
    readScenes(raw).map(({ id }) => id),
    ["s1", "s2", "s3"],
  );
  const broken = [
    { ...raw[0], args: { title: "x", shapes: [] } },
    ...raw.slice(1),
  ];
  assert.deepEqual(
    readScenes(broken).map(({ id }) => id),
    ["s3"],
  );
  assert.deepEqual(readScenes("no"), []);
  assert.deepEqual(readScenes([null, 3, {}, { id: "a" }]), []);
});
test("the tutor's list says what is seen, and opens no template variable", () => {
  const list = catalogue(readScenes(raw), "es")!;
  assert.match(list, /s1: Círculo\. El círculo\./);
  assert.match(list, /In sight: gold curve\./);
  assert.match(list, /Angles and circles look true/);
  assert.match(list, /Responde a la pregunta de s1/);
  assert.doesNotMatch(list, /\{\{|\}\}/);
  assert.equal(catalogue([], "es"), null);
});
test("an answer stays hidden until its question was answered", () => {
  const scenes = readScenes(raw);
  let call = emptyCall;
  const step = (event: LiveEvent) => {
    call = liveCall(call, event);
  };
  const say = (role: "tutor" | "learner", text: string, event: number) =>
    step({ type: "message", role, text, event });
  const tick = (now: number) =>
    step({ type: "tick", captions: newCaptions(), now });
  const show = (id: string, learner_answer?: string) => {
    const answer = openScene(scenes, call, { id, learner_answer });
    if (answer.board) step({ type: "board", board: answer.board, now: 0 });
    return answer;
  };
  say("learner", "Hola", 1);
  say("tutor", "Mira este círculo", 2);
  assert.match(show("s2", "elipse").text, /Show s1 and ask first/);
  assert.ok(show("s1").board);
  assert.match(show("s2", "elipse").text, /has not answered/);
  // The learner spoke before the question was on screen: it was not asked yet.
  step({ type: "interrupted" });
  assert.match(show("s1").text, /interrupted/);
  say("learner", "Espera, una cosa", 3);
  assert.match(show("s1").text, /interrupted/);
  say("tutor", "Dime", 4);
  assert.match(show("s2", "una cosa").text, /Show s1 and ask first/);
  assert.ok(show("s1").board);
  tick(1);
  assert.match(show("s2", "una cosa").text, /has not answered/);
  say("learner", "Una elipse", 5);
  // The same words sent again are not another answer.
  say("learner", "Una elipse", 5);
  assert.match(show("s2").text, /learner_answer/);
  assert.equal(show("s2", "una elipse").board?.title, "Elipse");
  // Going back to it needs no new answer.
  assert.ok(show("s2").board);
  assert.equal(show("s3").board?.joins, true);
  // The recap gets what came on screen, and nothing still on its way.
  assert.deepEqual(
    seenBoards(call).map(({ title }) => title),
    ["Círculo"],
  );
  tick(2);
  assert.deepEqual(
    seenBoards(call).map(({ title }) => title),
    ["Círculo", "Elipse", "Elipse", "Fórmula"],
  );
  assert.match(show("s9").text, /no such scene.*s1, s2, s3/);
});
