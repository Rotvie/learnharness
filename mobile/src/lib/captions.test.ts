import assert from "node:assert/strict";
import { test } from "node:test";
import {
  captionAt,
  closing,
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
test("a reply interrupted before its sound was never heard", () => {
  const captions = newCaptions();
  hear(captions, 1, timed("ab"), 0);
  hush(captions, 900, 2);
  assert.equal(wasCut(captions, 2), true);
  assert.equal(lettersSaid(captions, 2, 9999), 0);
  // A call that brings no timing only guesses how much was heard.
  const silent = newCaptions();
  hush(silent, 900, 2);
  hush(silent, 1900, 4);
  for (const event of [2, 4]) {
    assert.equal(wasCut(silent, event), true);
    assert.equal(lettersSaid(silent, event, 9999), null);
  }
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
    premise: "La nube se estira en una dirección.",
  });
  assert.deepEqual(phraseAt("", 0), { said: "", coming: "" });
});
test("a closing question is shown whole, with what it rests on", () => {
  const long =
    "Bed is four times as likely as roof. Now imagine a student at one third for each word. Given that every word starts from the same place, and that the teacher ranks sofa first, then bed, then roof, which word should be pushed down the most, and why?";
  const { from, question, premise } = closing(long)!;
  assert.match(question, /^Given that .* and why\?$/);
  assert.ok(question.length > 150, "longer than one phrase");
  assert.equal(premise, "Now imagine a student at one third for each word.");
  assert.deepEqual(phraseAt(long, from + 5), {
    said: "Given",
    coming: question.slice(5),
    premise,
  });
  // Until the voice gets to it, the words before it are shown as always.
  assert.equal(phraseAt(long, from - 5).premise, undefined);
  assert.equal(
    closing("Exacto. ¿Qué pasa si usas p. ej. PCA en vez de SVD?")!.question,
    "¿Qué pasa si usas p. ej. PCA en vez de SVD?",
  );
  assert.equal(
    closing(
      "Take one method vs. another, e.g. PCA. What changes with SVD vs. PCA?",
    )!.question,
    "What changes with SVD vs. PCA?",
  );
  assert.equal(
    closing("Two countries. What does the U.S. average tell us?")!.question,
    "What does the U.S. average tell us?",
  );
  // A variable at the end of a sentence is not an abbreviation.
  assert.equal(
    closing("We call the probability p. What is its value?")!.question,
    "What is its value?",
  );
  assert.equal(
    closing("Es así. Si T crece mucho, ¿qué queda del orden?")!.question,
    "Si T crece mucho, ¿qué queda del orden?",
  );
  // A long premise keeps its end, from a word's start.
  assert.match(
    closing(`${"word ".repeat(30)}and the last part. Why?`)!.premise,
    /^…word .*and the last part\.$/,
  );
  assert.equal(closing("¿Por qué? Piensa en la cama."), null);
  assert.equal(closing("La mitad de lo que..."), null, "interrupted");
  assert.deepEqual(closing("¿Por qué?"), {
    from: 0,
    question: "¿Por qué?",
    premise: "",
  });
  assert.equal(closing(`¿${"x ".repeat(200)}?`), null, "too long to stay");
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

test("what the learner spoke over is not shown, not even dim", () => {
  const text = "The answer is nine. Why?";
  const all = text.length;
  assert.deepEqual(captionAt(text, all, 0, true), { said: "", coming: "" });
  assert.deepEqual(captionAt(text, all, 10, true), {
    said: "The answer",
    coming: "",
  });
  assert.equal(captionAt(text, 0, 0, false).coming, text);
  assert.equal(captionAt(text, all, 0, false).said, "Why?");
});
test("a question is the end only once the whole reply is there", () => {
  const text = "The answer is nine here. Right, but why?";
  assert.equal(phraseAt(text, text.length, false).premise, undefined);
  assert.equal(phraseAt(text, text.length).premise, "The answer is nine here.");
});
test("a closing question is found quoted, or written on two lines", () => {
  for (const [open, close] of ["‘’", "''", "“”"])
    assert.equal(
      closing(`Exacto. ${open}Why nine?${close}`)?.question,
      `${open}Why nine?${close}`,
    );
  assert.equal(
    closing("Look at this. Why does it\ngrow with the angle?")?.question,
    "Why does it\ngrow with the angle?",
  );
});
