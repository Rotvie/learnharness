import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hear,
  hush,
  lettersSaid,
  newCaptions,
  phraseAt,
  phrases,
  spokenUntil,
  wasCut,
} from "./captions";

/** One character every 100 ms, timed from the start of its own piece. */
const timed = (text: string) => ({
  chars: [...text],
  char_start_times_ms: [...text].map((_, index) => index * 100),
  char_durations_ms: [...text].map(() => 100),
});

test("pieces that arrive early wait for the ones before them", () => {
  const captions = newCaptions();
  hear(captions, 1, timed("hola "), 1000);
  hear(captions, 1, timed("mundo"), 1010);
  // Sound starts 200 ms after the data: at 1200.
  assert.equal(lettersSaid(captions, 1, 1100), 0);
  assert.equal(lettersSaid(captions, 1, 1550), 4);
  assert.equal(lettersSaid(captions, 1, 1700), 5);
  assert.equal(lettersSaid(captions, 1, 9999), 9);
  assert.equal(lettersSaid(captions, 2, 9999), null);
});
test("expression marks are not words, even split between pieces", () => {
  const captions = newCaptions();
  hear(captions, 1, timed("[wa"), 0);
  hear(captions, 1, timed("rm] sí"), 0);
  assert.equal(lettersSaid(captions, 1, 9999), 2);
});
test("an interruption stops the words where they were", () => {
  const captions = newCaptions();
  hear(captions, 1, timed("abcdefghij"), 0);
  hush(captions, 600);
  assert.equal(lettersSaid(captions, 1, 9999), 5);
  // The next reply starts at once, not after what was never said.
  hear(captions, 2, timed("ab"), 700);
  assert.equal(lettersSaid(captions, 2, 900), 1);
});
test("whole words light up", () => {
  assert.equal(spokenUntil("¿Qué es PCA?", 0), 0);
  assert.equal(spokenUntil("¿Qué es PCA?", 1), 4);
  assert.equal(spokenUntil("¿Qué es PCA?", 4), 7);
  assert.equal(spokenUntil("¿Qué es PCA?", 99), 12);
});
test("phrases cover the text once, in order, in readable sizes", () => {
  const text =
    "Exacto. En esas direcciones todos los puntos valen casi lo mismo, así que al quitarlas apenas cambia dónde está cada punto, y por eso lo que descartas es casi constante para todos.\n\n¿Qué pasaría si las cien variables tuvieran la misma varianza?";
  const parts = phrases(text);
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.ok(parts.every((part) => text.startsWith(part.text, part.from)));
  assert.ok(parts.every((part) => part.text.trim().length <= 160));
  assert.match(parts.at(-1)!.text, /^\s*¿Qué pasaría/);
});
test("the question stays once everything was said", () => {
  const text = "La nube se estira en una dirección. ¿Cuál elegirías tú?";
  assert.deepEqual(phraseAt(text, 0), {
    said: "",
    coming: "La nube se estira en una dirección.",
  });
  assert.deepEqual(phraseAt(text, text.length), {
    said: "¿Cuál elegirías tú?",
    coming: "",
  });
  assert.deepEqual(phraseAt("", 0), { said: "", coming: "" });
});
test("late audio of an interrupted reply does not delay the next one", () => {
  const captions = newCaptions();
  const said = (chars: string, each: number) => ({
    chars: [...chars],
    char_start_times_ms: [...chars].map((_, index) => index * each),
    char_durations_ms: [...chars].map(() => each),
  });
  hear(captions, 1, said("Hola", 100), 0);
  hush(captions, 300);
  hear(captions, 1, said("tarde", 400), 310);
  hear(captions, 2, said("Dime", 100), 500);
  assert.equal(lettersSaid(captions, 2, 750), 1);
  assert.equal(wasCut(captions, 1), true);
  assert.equal(wasCut(captions, 2), false);
});
