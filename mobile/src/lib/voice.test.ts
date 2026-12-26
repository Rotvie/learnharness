import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clock,
  emptyCall,
  followUp,
  liveCall,
  spokenText,
  whileCalling,
} from "./voice";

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
});
