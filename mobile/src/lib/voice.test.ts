import assert from "node:assert/strict";
import { test } from "node:test";
import { hear, newCaptions } from "./captions";
import {
  boardOf,
  clock,
  deleteFailure,
  emptyCall,
  followUp,
  readLanguage,
  liveCall as step,
  spokenText,
  whileCalling,
} from "./voice";
import { keptAfter, RpcError } from "./transport";

let clockNow = 0;
/** A step of the call with no sound, each long after the one before. */
const liveCall: typeof step = (state, action) =>
  step(step(state, action), {
    type: "tick",
    captions: newCaptions(),
    now: (clockNow += 10_000),
  });

const say = (
  state = emptyCall,
  role: "tutor" | "learner",
  text: string,
  event: number,
) => liveCall(state, { type: "message", role, text, event });

test("turns arrive in order, without expression marks or empty lines", () => {
  let call = say(emptyCall, "tutor", "[warm] Hola. ¿Qué sabes?", 1);
  call = say(call, "learner", "  ", 2);
  call = say(call, "learner", "...", 2);
  call = say(call, "learner", "Que mide la ventaja", 3);
  assert.deepEqual(
    call.turns.map(({ role, text }) => [role, text]),
    [
      ["tutor", "Hola. ¿Qué sabes?"],
      ["learner", "Que mide la ventaja"],
    ],
  );
});
test("a reply sent twice is shown once", () => {
  const call = say(say(emptyCall, "tutor", "Uno", 1), "tutor", "Uno y dos", 1);
  assert.deepEqual(
    call.turns.map((turn) => turn.text),
    ["Uno y dos"],
  );
});
test("an interrupted reply keeps only what was heard", () => {
  let call = say(emptyCall, "tutor", "La ventaja compara y además", 4);
  call = say(call, "learner", "Espera", 5);
  call = liveCall(call, { type: "correction", text: "La ventaja", event: 4 });
  assert.equal(call.turns[0].text, "La ventaja");
  assert.equal(call.turns[1].text, "Espera");
  call = liveCall(call, { type: "correction", text: "", event: 4 });
  assert.equal(call.turns.length, 1);
});
test("boards are bounded and empty ones ignored", () => {
  let call = liveCall(emptyCall, {
    type: "board",
    board: { title: "Vacía", markdown: "  " },
  });
  assert.equal(call.boards.length, 0);
  call = liveCall(call, {
    type: "board",
    board: { title: "PPO", markdown: "x".repeat(9000) },
  });
  assert.equal(call.boards[0].markdown.length, 4000);
});
test("mathematical brackets survive", () => {
  assert.equal(spokenText("el intervalo [0, 1]"), "el intervalo [0, 1]");
  // Two pieces of one reply, joined with no space.
  assert.equal(
    spokenText("Hasta pronto.Exacto. ¿Listo?¡Ya!"),
    "Hasta pronto. Exacto. ¿Listo? ¡Ya!",
  );
  assert.equal(spokenText("vale 0.5 en R.L."), "vale 0.5 en R.L.");
});
test("a signal after hanging up is dropped, not thrown", () => {
  let sent = 0;
  assert.equal(
    whileCalling(() => sent++),
    true,
  );
  assert.equal(
    whileCalling(() => {
      throw new Error("No active conversation. Call startSession() first.");
    }),
    false,
  );
  assert.equal(sent, 1);
});
test("clock and follow-up text", () => {
  assert.equal(clock(605), "10:05");
  assert.match(
    followUp("PPO", ["el ratio", "el clip"]),
    /- el ratio\n- el clip/,
  );
  assert.match(followUp("PPO", ["the clip"], "en"), /still open.*\n- the clip/);
  assert.deepEqual([null, "fr", "en"].map(readLanguage), ["es", "es", "en"]);
});

const part = (state = emptyCall, text: string, event: number) =>
  liveCall(state, { type: "part", text, event });
test("a reply grows as it is written and is completed once", () => {
  let call = part(emptyCall, "[wa", 1);
  assert.equal(call.turns[0].text, "");
  call = part(call, "rm] La nube", 1);
  call = part(call, " se estira.", 1);
  assert.equal(call.turns[0].text, "La nube se estira.");
  call = say(call, "tutor", "[warm] La nube se estira. ¿Dónde?", 1);
  assert.equal(call.turns.length, 1);
  assert.equal(call.turns[0].text, "La nube se estira. ¿Dónde?");
  // A piece that arrives late adds nothing.
  assert.equal(part(call, "¿Dónde?", 1), call);
});
test("a reply cut in two by a drawing is one turn", () => {
  let call = say(emptyCall, "tutor", "Mira esta nube.", 2);
  call = say(call, "tutor", "¿Hacia dónde se estira?", 2);
  assert.deepEqual(
    call.turns.map(({ text }) => text),
    ["Mira esta nube. ¿Hacia dónde se estira?"],
  );
  // The learner's own words with the same number are another turn.
  call = say(call, "learner", "Hacia arriba", 2);
  assert.equal(call.turns.length, 2);
});
test("a drawing keeps its formula, and a broken one leaves only that", () => {
  const steps = { title: "Ciclo", steps: ["a", "b"], latex: "$x^2$" };
  let call = liveCall(emptyCall, {
    type: "board",
    board: boardOf("draw_flow", steps),
  });
  assert.equal(call.boards[0].markdown, "$$\nx^2\n$$");
  assert.ok(call.boards[0].visual);
  call = liveCall(call, {
    type: "board",
    board: boardOf("draw_plane", { title: "Rota", shapes: [], latex: "y" }),
  });
  assert.equal(call.boards[1].visual, undefined);
  call = liveCall(call, {
    type: "board",
    board: boardOf("draw_plane", { title: "Vacía", shapes: [] }),
  });
  assert.equal(call.boards.length, 2);
});
test("a formula joins the drawing only when the tutor says it belongs there", () => {
  const show = (state: typeof emptyCall, tool: string, input: object) =>
    liveCall(state, { type: "board", board: boardOf(tool, { ...input }) });
  const drawn = show(emptyCall, "draw_flow", {
    title: "Ciclo",
    steps: ["a", "b"],
  });
  const joined = show(drawn, "show_on_screen", {
    title: "F",
    markdown: "$x$",
    with_drawing: true,
  });
  assert.equal(joined.boards[1].visual, joined.boards[0].visual);
  assert.equal(joined.boards[1].markdown, "$x$");
  const alone = show(joined, "show_on_screen", {
    title: "G",
    markdown: "$y$",
  });
  assert.equal(alone.boards[2].visual, undefined);
});
test("a board knows how far the reply had come when it appeared", () => {
  const board = boardOf("draw_flow", { title: "Ciclo", steps: ["a", "b"] });
  const first = liveCall(emptyCall, { type: "board", board });
  assert.deepEqual(first.boards[0].since, {
    event: -1,
    at: 0,
    letters: 0,
    asked: 0,
    said: 0,
    answers: 0,
  });
  const spoken = say(first, "tutor", "Es un ciclo.", 3);
  const second = liveCall(spoken, { type: "board", board });
  assert.deepEqual(second.boards[1].since, {
    event: 3,
    at: 12,
    letters: 9,
    asked: 0,
    said: 9,
    answers: 0,
  });
  const cut = liveCall(second, { type: "correction", text: "Es", event: 3 });
  assert.equal(cut.boards[1].since.at, 2);
});
test("an interruption after a drawing keeps what was said before it", () => {
  let call = say(emptyCall, "tutor", "Es un ciclo.", 3);
  call = say(call, "tutor", "Fíjate en la flecha que baja.", 3);
  call = liveCall(call, {
    type: "correction",
    text: "Fíjate en la...",
    original: "Fíjate en la flecha que baja.",
    event: 3,
  });
  assert.equal(call.turns[0].text, "Es un ciclo. Fíjate en la...");
});

test("only an older computer's own refusal asks for an update", () => {
  const refused = "Request unavailable on mobile";
  assert.match(deleteFailure(new RpcError(refused, 403)), /^Update/);
  assert.equal(deleteFailure(new RpcError("Revoked", 403)), "Revoked");
  assert.equal(deleteFailure(new RpcError("Still open", 409)), "Still open");
});

test("deleted content stays off the screen after a later timeout", () => {
  const timeout = new Error("The computer took too long to respond.");
  assert.equal(keptAfter(timeout, "recap"), "recap");
  const gone = keptAfter(
    new RpcError("Voice session not found.", 404),
    "recap",
  );
  assert.equal(gone, null);
  assert.equal(keptAfter(timeout, gone), null);
});

test("a board waits for the words it goes with, and an interruption drops it", () => {
  const board = (title: string) =>
    boardOf("draw_flow", { title, steps: ["a", "b"] });
  const captions = newCaptions();
  const text = "Mira este ciclo de dos pasos. ";
  const chars = [...text.repeat(2)];
  hear(
    captions,
    3,
    {
      chars,
      char_start_times_ms: chars.map((_, index) => index * 100),
      char_durations_ms: chars.map(() => 100),
    },
    0,
  );
  let call = step(emptyCall, { type: "board", board: board("uno"), now: 0 });
  call = step(call, { type: "message", role: "tutor", text, event: 3 });
  call = step(call, { type: "board", board: board("dos"), now: 0 });
  call = step(call, { type: "tick", captions, now: 0 });
  const at = (now: number) => step(call, { type: "tick", captions, now });
  assert.deepEqual(
    at(300).boards.map(({ title }) => title),
    ["uno"],
  );
  assert.equal(at(1500).coming.length, 1);
  // The first one stays a while, however fast the voice goes.
  const seen = at(300);
  const then = (now: number, state = seen) =>
    step(state, { type: "tick", captions, now }).boards.length;
  assert.deepEqual([then(3900), then(4000)], [1, 2]);
  const answered = step(seen, {
    type: "message",
    role: "learner",
    text: "Ya",
    event: 4,
  });
  assert.equal(then(3000, answered), 2);
  // The reply ended, or no sound ever came: it is shown all the same.
  assert.equal(at(60_000).coming.length, 0);
  const silent = (now: number) =>
    step(
      { ...call, boards: [] },
      { type: "tick", captions: newCaptions(), now },
    ).coming.length;
  assert.deepEqual([silent(1000), silent(1600)], [1, 0]);
  const cut = step(at(1500), { type: "interrupted" });
  assert.deepEqual([cut.boards.length, cut.coming.length], [1, 0]);
  // What the reply still asks for came too late, until someone speaks again.
  const late = (state: typeof call) =>
    step(state, { type: "board", board: board("tres"), now: 1600 }).coming;
  const piece = (event: number) =>
    step(cut, { type: "part", text: " Y sigo", event });
  assert.equal(late(cut).length, 0);
  assert.equal(late(piece(3)).length, 0);
  assert.equal(late(piece(4)).length, 1);
  const asked = step(cut, {
    type: "message",
    role: "learner",
    text: "¿Por qué?",
    event: 4,
  });
  // A tool of the old reply can still follow the learner's words.
  const drawn = (event: number, state = asked) =>
    step(state, {
      type: "board",
      board: board("tres"),
      now: 1600,
      event,
    }).coming;
  assert.equal(late(asked).length, 0);
  assert.equal(drawn(3).length, 0);
  // Not even once the next reply began.
  const next = step(asked, { type: "part", text: "Mira.", event: 5 });
  assert.deepEqual([drawn(3, next).length, drawn(5, next).length], [0, 1]);
  // An id that names no reply must not empty the board for the whole call.
  assert.deepEqual([drawn(0).length, drawn(0, next).length], [0, 1]);
  // It opens the next reply, so it waits for no words.
  assert.deepEqual(drawn(5)[0].since, {
    event: -1,
    at: 0,
    letters: 0,
    asked: 1600,
    said: 23,
    answers: 1,
  });
});
test("boards asked for in a row come on screen one by one", () => {
  let call = emptyCall;
  const ask = (title: string, joins = false) => {
    call = step(call, {
      type: "board",
      board: { title, markdown: title, joins },
      now: 0,
    });
  };
  ask("uno");
  ask("dos");
  ask("tres");
  const captions = newCaptions();
  const shown: [string, number][] = [];
  for (let now = 0; now < 20_000; now += 80) {
    const before = call.boards.length;
    call = step(call, { type: "tick", captions, now });
    if (call.boards.length > before)
      shown.push([call.boards.at(-1)!.title, now]);
  }
  assert.deepEqual(shown, [
    ["uno", 0],
    ["dos", 4000],
    ["tres", 8000],
  ]);
});
test("a formula that joins its drawing does not wait", () => {
  const asked = [
    boardOf("draw_flow", { title: "Ciclo", steps: ["a", "b"] }),
    { title: "F", markdown: "$x$", joins: true },
  ].reduce(
    (state, board) => step(state, { type: "board", board, now: 0 }),
    emptyCall,
  );
  const tick = (state: typeof asked, now: number) =>
    step(state, { type: "tick", captions: newCaptions(), now });
  assert.equal(tick(tick(asked, 0), 80).boards.length, 2);
});
test("the whole reply, arriving late, does not undo what was heard", () => {
  const whole = "La ventaja compara y además";
  let call = part(emptyCall, whole, 4);
  call = step(call, { type: "correction", text: "La ventaja", event: 4 });
  call = say(call, "tutor", whole, 4);
  call = part(call, " mucho", 4);
  assert.deepEqual(
    call.turns.map(({ text }) => text),
    ["La ventaja"],
  );
  assert.equal(say(call, "tutor", "Dime", 6).turns.length, 2);
});
test("a reply nobody heard does not come back", () => {
  const whole = "Nadie oyó esto.";
  let call = part(emptyCall, whole, 1);
  call = step(call, { type: "interrupted" });
  call = step(call, { type: "correction", text: "", event: 1 });
  call = part(say(call, "tutor", whole, 1), " Ni esto.", 1);
  assert.deepEqual(call.turns, []);
  // Not after another interruption either.
  call = say(step(call, { type: "interrupted" }), "tutor", whole, 1);
  assert.deepEqual(call.turns, []);
  call = say(call, "learner", "Espera", 2);
  assert.equal(say(call, "tutor", "Dime", 3).turns.length, 2);
});
test("an earlier reply whose text comes late is still shown", () => {
  let call = part(emptyCall, "Y ahora esto.", 2);
  call = step(call, { type: "interrupted" });
  call = say(call, "tutor", "Lo de antes.", 1);
  assert.equal(call.turns.length, 2);
  // Even if what was heard of it was told first.
  call = step(emptyCall, { type: "correction", text: "Lo de", event: 1 });
  assert.equal(say(call, "tutor", "Lo de antes.", 1).turns.length, 1);
});
