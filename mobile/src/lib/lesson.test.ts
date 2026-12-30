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
  assert.match(show("s2").text, /has not answered yet\. Help/);
  assert.match(show("s2", " ").text, /has not answered yet\. Help/);
  assert.equal(show("s2", "una elipse").board?.title, "Elipse");
  // Going back to it needs no new answer.
  assert.ok(show("s2").board);
  say(
    "tutor",
    "Estirar en una dirección y encoger en otra: eso es una elipse, y por eso el dibujo se ve estirado.",
    6,
  );
  assert.equal(show("s3").board?.joins, true);
  // The recap gets what came on screen, and nothing still on its way.
  assert.deepEqual(
    seenBoards(call).map(({ title }) => title),
    ["Círculo"],
  );
  for (const now of [2000, 4100, 8200, 12_300]) tick(now);
  assert.deepEqual(
    seenBoards(call).map(({ title }) => title),
    ["Círculo", "Elipse", "Elipse", "Fórmula"],
  );
  assert.match(show("s9").text, /no such scene.*s1, s2, s3/);
});

test("two scenes in a row wait for the first one to be explained", () => {
  // As in a real call: both were asked for with no words between them, and the
  // first one was never seen.
  const scenes = readScenes(
    ["s1", "s2", "s3"].map((id) => ({
      id,
      tool: "show_on_screen",
      args: { title: id, markdown: "$x$" },
      shows: "x",
      explain: `Why ${id}.`,
    })),
  );
  const held = new Map<string, number>();
  let call = emptyCall;
  const step = (event: LiveEvent) => {
    call = liveCall(call, event);
  };
  const show = (id: string) => {
    const answer = openScene(scenes, call, { id }, undefined, held);
    if (answer.board) step({ type: "board", board: answer.board, now: 0 });
    return answer;
  };
  const write = (text: string, event: number) =>
    step({ type: "part", text, event });
  step({ type: "message", role: "learner", text: "Hola", event: 1 });
  // Opening the reply, before any word of it.
  assert.match(show("s1").text, /^On the board: s1\. .*Explain it: Why s1\.$/);
  assert.equal(
    show("s2").text,
    'Not shown yet. Speak now: explain "s1" first, and do not draw this one yourself.',
  );
  assert.ok(!show("s2").board, "insisting changes nothing");
  write("Now the numbers. ", 2);
  assert.ok(!show("s2").board, "a passing phrase is not an explanation");
  write(
    "The teacher's share pulls the score up and the student's own share pulls it down.",
    2,
  );
  assert.ok(show("s2").board);
  // Going back repeats the board, not the same words.
  assert.doesNotMatch(show("s1").text, /Explain it/);
  // Nor asks for its explanation again.
  write(
    " They balance when both match, and then nothing is left to push anywhere on the board.",
    2,
  );
  show("s1");
  assert.ok(openScene(scenes, call, { id: "s3" }, undefined, held).board);
  // The learner spoke: what was on the board is theirs to ask about.
  step({ type: "message", role: "learner", text: "Entiendo", event: 3 });
  assert.ok(show("s3").board);
});
test("a board drawn on request is explained before the next scene", () => {
  const scenes = readScenes([
    {
      id: "s1",
      tool: "show_on_screen",
      args: { title: "Uno", markdown: "$x$" },
    },
  ]);
  const call = liveCall(
    {
      ...emptyCall,
      turns: [{ role: "learner", text: "¿Y el doble?", event: 1 }],
    },
    { type: "board", board: { title: "El doble", markdown: "$2x$" }, now: 0 },
  );
  assert.match(openScene(scenes, call, { id: "s1" }).text, /"El doble" first/);
  const untitled = {
    ...call,
    coming: call.coming.map((board) => ({ ...board, title: "" })),
    boards: call.boards.map((board) => ({ ...board, title: "" })),
  };
  assert.match(
    openScene(scenes, untitled, { id: "s1" }).text,
    /"the board" first/,
  );
  const told = liveCall(call, {
    type: "part",
    text: "Dos veces equis: cada valor de la entrada sale con el doble de tamaño, siempre.",
    event: 2,
  });
  assert.ok(openScene(scenes, told, { id: "s1" }).board);
});
test("a tutor that only insists gets its scene in the end", () => {
  const scenes = readScenes(
    ["s1", "s2"].map((id) => ({
      id,
      tool: "show_on_screen",
      args: { title: id, markdown: "$x$" },
    })),
  );
  const held = new Map<string, number>();
  const first = openScene(scenes, emptyCall, { id: "s1" }, undefined, held);
  const call = liveCall(emptyCall, { type: "board", board: first.board! });
  const tries = [1, 2, 3, 4].map(
    () => !!openScene(scenes, call, { id: "s2" }, undefined, held).board,
  );
  assert.deepEqual(tries, [false, false, false, true]);
});

test("a reply cut short does not leave the next scene waiting for more", () => {
  const scenes = readScenes(
    ["s1", "s2"].map((id) => ({
      id,
      tool: "show_on_screen",
      args: { title: id, markdown: "$x$" },
    })),
  );
  const part = (text: string, event: number): LiveEvent => ({
    type: "part",
    text,
    event,
  });
  let call = liveCall(emptyCall, part("palabra ".repeat(20), 1));
  call = liveCall(call, {
    type: "board",
    board: openScene(scenes, call, { id: "s1" }).board!,
    now: 0,
  });
  call = liveCall(call, { type: "tick", captions: newCaptions(), now: 5000 });
  call = liveCall(call, { type: "interrupted" });
  // The correction can come after the next reply began.
  const late = liveCall(liveCall(call, part("palabra ".repeat(10), 2)), {
    type: "correction",
    text: "Pa",
    event: 1,
  });
  assert.ok(openScene(scenes, late, { id: "s2" }).board);
  call = liveCall(call, { type: "correction", text: "Pa", event: 1 });
  call = liveCall(call, part("palabra ".repeat(4), 2));
  assert.ok(!openScene(scenes, call, { id: "s2" }).board);
  call = liveCall(call, part("palabra ".repeat(6), 2));
  assert.ok(openScene(scenes, call, { id: "s2" }).board);
});
