import assert from "node:assert/strict";
import { test } from "node:test";
import { heardUntil } from "./captions";
import { mentions, pointedAt } from "./pointing";
import { readVisual, type Visual } from "./visual";

const plane = (shapes: Record<string, unknown>[]) =>
  readVisual({ tool: "draw_plane", shapes })!;
const point = (label: string, x: number, tone = "main") => ({
  kind: "point",
  x,
  y: 1,
  label,
  tone,
});
/** What each mention lights up, as "words → figures". */
const read = (visual: Visual, text: string) =>
  mentions(visual, text)
    .filter(({ figures }) => figures.length)
    .map(
      ({ from, to, figures }) => `${text.slice(from, to)} → ${figures.join()}`,
    );
const curve = plane([
  { kind: "curve", formula: "x^2", tone: "muted", label: "loss" },
  point("P", -1, "second"),
  point("Q", 2, "second"),
  { kind: "segment", x: -1, y: 1, x2: 2, y2: 4, dashed: true, tone: "second" },
]);

test("a figure is found by its label, or by its kind and look", () => {
  assert.deepEqual(read(curve, "Mira la recta punteada azul."), [
    "recta punteada azul → 3",
  ]);
  assert.deepEqual(read(curve, "Follow the dashed blue line."), [
    "dashed blue line → 3",
  ]);
  assert.deepEqual(read(curve, "Fíjate en P. The loss is low."), [
    "P → 1",
    "loss → 0",
  ]);
  assert.deepEqual(read(curve, "Los dos puntos azules"), [
    "puntos azules → 1,2",
  ]);
});
test("two joined names stay lit together", () => {
  assert.deepEqual(read(curve, "Pasa por P y Q"), ["P → 1", "Q → 1,2"]);
});
test("a doubtful name points at nothing", () => {
  for (const text of [
    "Una recta vertical corta la curva.",
    "el punto azul",
    "la flecha azul",
    "la recta, azul como el cielo",
    "cinco mil P",
    "dos P",
    "P más Q",
    "k por P",
    "P por Q",
    "P - Q",
    "P sub dos",
    "P dos",
    "P₂",
    "p es una probabilidad",
    "a loss function",
  ])
    assert.deepEqual(read(curve, text), [], text);
  const twins = plane([point("P", 0), point("P", 1)]);
  assert.deepEqual(read(twins, "el punto P"), []);
});
test("labels are matched as they are said aloud", () => {
  const visual = plane([
    { kind: "arrow", x2: 1, y2: 0, label: "$v_1$" },
    { kind: "arrow", x2: 0, y2: 1, label: "$\\vec{e}_2$" },
    point("P+Q", 1),
    point("P", 2),
    point("2G", 3),
    point("$\\lambda$", 4),
    point("$\\frac{a}{b}$", 5),
  ]);
  assert.deepEqual(read(visual, "v uno, v sub uno; v one. V1"), [
    "v uno → 0",
    "v sub uno → 0",
    "v one → 0",
  ]);
  assert.deepEqual(read(visual, "e dos"), ["e dos → 1"]);
  assert.deepEqual(read(visual, "P más Q. P plus Q"), [
    "P más Q → 2",
    "P plus Q → 2",
  ]);
  assert.deepEqual(read(visual, "dos G, lambda"), [
    "dos G → 4",
    "lambda → 4,5",
  ]);
});
test("a one-letter word is only a name after its kind", () => {
  const visual = plane([point("A", 0), point("B", 1)]);
  assert.deepEqual(read(visual, "A ver, el punto A y B."), [
    "A → 0",
    "B → 0,1",
  ]);
});
test("bars and steps are found too", () => {
  const bars = readVisual({
    tool: "draw_bars",
    items: [
      { label: "gato", value: 1 },
      { label: "perro", value: 2 },
    ],
  })!;
  assert.deepEqual(read(bars, "El gato y la barra de abajo"), [
    "gato → 0",
    "barra de abajo → 1",
  ]);
  const flow = readVisual({ tool: "draw_flow", steps: ["Reward", "Update"] })!;
  assert.deepEqual(read(flow, "Del reward sale el update"), [
    "reward → 0",
    "update → 1",
  ]);
});
test("a figure lights up as it is said and goes out with its sentence", () => {
  const text = "Mira P, que está en 1.5 y sube. Ahora piensa en Q.";
  const found = mentions(curve, text);
  const at = (part: string) => text.indexOf(part);
  assert.deepEqual(pointedAt(found, text, at("P")), []);
  assert.deepEqual(pointedAt(found, text, at("P") + 1), [1]);
  assert.deepEqual(pointedAt(found, text, at("sube")), [1]);
  assert.deepEqual(pointedAt(found, text, at("piensa")), []);
  assert.deepEqual(pointedAt(found, text, text.length), [2]);
  // The drawing came later: P was said of the one before.
  const later = mentions(curve, text, at("que"));
  assert.deepEqual(pointedAt(later, text, at("sube")), []);
});
test("an unclear name puts out the one before it", () => {
  const mixed = plane([
    point("P", 0),
    point("Q", 1, "second"),
    point("R", 2, "second"),
  ]);
  const text = "Mira P, luego el punto azul";
  const found = mentions(mixed, text);
  assert.deepEqual(pointedAt(found, text, 6), [0]);
  assert.deepEqual(pointedAt(found, text, text.length), []);
  const joined = "P and blue point";
  assert.deepEqual(
    pointedAt(mentions(mixed, joined), joined, joined.length),
    [],
  );
});
test("what was said before the drawing does not join in", () => {
  assert.deepEqual(
    mentions(curve, "P y Q", 1).map(({ figures }) => figures),
    [[2]],
  );
});
test("a figure waits for its own first letter", () => {
  const text = "Mira P";
  const found = mentions(curve, text);
  assert.deepEqual(pointedAt(found, text, heardUntil(text, 4)), []);
  assert.deepEqual(pointedAt(found, text, heardUntil(text, 5)), [1]);
});
test("an article is not a figure", () => {
  const visual = plane([point("a", 0), point("b", 1)]);
  assert.deepEqual(read(visual, "Move the point a little"), []);
  assert.deepEqual(read(visual, "el punto b"), ["b → 1"]);
});
test("a name that ends its sentence does not just flash", () => {
  const text = "Mira P. Ahora piensa en otra cosa distinta.";
  const found = mentions(curve, text);
  assert.deepEqual(pointedAt(found, text, text.indexOf("piensa")), [1]);
  assert.deepEqual(pointedAt(found, text, text.indexOf("distinta")), []);
});
