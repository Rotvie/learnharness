import assert from "node:assert/strict";
import { test } from "node:test";
import { construct } from "./construction";
import {
  readSequence,
  readVisual,
  reportPlane,
  sampleWhole,
  type Plane,
  type Shape,
} from "./visual";

const E = {
  kind: "curve",
  formula: "sqrt(x^3-2*x+3)",
  mirror: true,
  name: "E",
};
const P = { kind: "point", on: "E", x: -1, label: "P" };
const on = (x: number, label: string, lower = false) => ({
  kind: "point",
  on: "E",
  x,
  label,
  lower,
});
const L = { kind: "line", through: ["P", "Q"], name: "L" };
const R = { kind: "intersection", of: ["L", "E"], label: "R" };
const S = { kind: "reflection", of: ["R"], label: "P+Q" };
const at = (shapes: Record<string, unknown>[], name: string) =>
  construct(shapes).points.find((point) => point.name === name)!.at;
const near = (point: { x: number; y: number }, x: number, y: number) =>
  assert.ok(
    Math.abs(point.x - x) < 1e-3 && Math.abs(point.y - y) < 1e-3,
    JSON.stringify(point),
  );
const refused = (shapes: Record<string, unknown>[], reason: RegExp) => {
  assert.match(reportPlane({ shapes }).text, reason);
  assert.equal(readVisual({ tool: "draw_plane", shapes }), null);
};
const plane = (shapes: unknown[], ...earlier: unknown[][]) =>
  readSequence(
    [...earlier, shapes].map((item) => ({ tool: "draw_plane", shapes: item })),
  ) as Plane;

// The three lines the tutor drew wrong in a real talk, with their true answers.
test("a line meets the curve a third time, on either branch", () => {
  near(at([E, P, on(3, "Q"), L, R], "R"), -1.4747, 1.6559);
  near(at([E, P, on(1, "Q", true), L, R], "R"), 2.9142, -4.682);
  near(at([E, P, on(1, "Q", true), L, R, S], "P+Q"), 2.9142, 4.682);
});
test("a tangent counts its point twice, close to the tip of the curve", () => {
  const T = { kind: "line", tangent_at: "P", on: "E", name: "L" };
  near(at([E, on(1, "P"), T, R], "R"), -1.875, 0.3977);
  // On y² = x³ + 1, (2, 3) has order six: its double is (0, 1).
  const C = { ...E, formula: "sqrt(x^3+1)" };
  near(at([C, on(2, "P"), T, R], "R"), 0, -1);
  // Where the curve crosses the axis the tangent is vertical.
  refused([C, on(-1, "P"), T, R], /vertical/);
  // The third crossing can be the very tip, where neither branch changes sign.
  near(at([C, on(0, "P"), on(2, "Q"), L, R], "R"), -1, 0);
});
test("agrees with the addition formula across many pairs", () => {
  const height = (x: number) => Math.sqrt(x ** 3 - 2 * x + 3);
  for (let a = -1.8; a < 2; a += 0.37)
    for (let b = a + 0.45; b < 2.6; b += 0.41)
      for (const lower of [false, true]) {
        const [ya, yb] = [height(a), lower ? -height(b) : height(b)];
        const m = (yb - ya) / (b - a);
        const x = m * m - a - b;
        if (Math.abs(x - (a + b) / 2) > 8.9) continue;
        near(
          at([E, on(a, "P"), on(b, "Q", lower), L, R], "R"),
          x,
          ya + m * (x - a),
        );
      }
});
test("what does not exist is refused with a reason, whole", () => {
  refused([E, P, { ...L }], /no earlier point named "Q"/);
  refused([E, on(-4, "P")], /does not exist at x = -4/);
  refused([E, P, on(-1, "Q", true), L, R], /vertical/);
  refused([E, P, on(-1, "Q"), L], /two different points/);
  refused(
    [E, P, { kind: "point", x: 3, y: 4.8, label: "Q" }, L, R],
    /only near/,
  );
  refused(
    [E, P, on(1, "P"), { ...L, through: ["P", "P"] }],
    /two shapes are named/,
  );
});
test("several crossings need a choice, and a pole is not one", () => {
  const wave = { kind: "curve", formula: "sin(x)", name: "E" };
  const flat = [
    wave,
    { kind: "point", on: "E", x: 0, label: "P" },
    { kind: "point", on: "E", x: Math.PI, label: "Q" },
    L,
  ];
  refused([...flat, R], /add x to choose/);
  near(at([...flat, { ...R, x: 6 }], "R"), 2 * Math.PI, 0);
  const pole = { kind: "curve", formula: "1/x", name: "E" };
  refused(
    [pole, on(-1, "P"), on(1, "Q"), L, R],
    /does not meet the curve again nearby/,
  );
});
test("every point is inside the drawing, which is not flattened by the curve", () => {
  const { shapes, x, y } = plane([E, P, on(1, "Q", true), L, R, S]);
  for (const shape of shapes)
    if (shape.kind === "point")
      assert.ok(
        shape.at.x > x[0] &&
          shape.at.x < x[1] &&
          shape.at.y > y[0] &&
          shape.at.y < y[1],
      );
  assert.ok(y[1] < 8);
});
test("the next step keeps what was there and never shrinks the scene", () => {
  const first = [E, P, on(1, "Q", true), L];
  const before = plane(first);
  const next = plane([...first, R, S], first);
  assert.deepEqual(next.kept, [true, true, true, true, false, false]);
  assert.ok(
    next.x[0] <= before.x[0] &&
      next.x[1] >= before.x[1] &&
      next.y[0] <= before.y[0],
  );
  // The same names in another example are not the same scene.
  const other = plane([E, on(0, "P"), on(2, "Q"), L], first);
  assert.ok(other.kept.every((kept) => !kept));
});
test("the tutor is told where things are", () => {
  assert.equal(
    reportPlane({ shapes: [E, P, on(1, "Q", true), L, R] }).text,
    "Drawn. The axes have different scales: do not point at angles, lengths or circles. P = (-1, 2), above the x axis. Q = (1, -1.41), below the x axis. R = (2.91, -4.68), below the x axis.",
  );
});
test("drawings from before still read the same", () => {
  const old = plane([
    { kind: "curve", formula: "(x-1)^2", label: "loss" },
    { kind: "point", x: 1, y: 0, label: "mínimo" },
  ]);
  assert.deepEqual(
    old.shapes.map(({ kind }: Shape) => kind),
    ["curve", "point"],
  );
});

const touch = { kind: "line", tangent_at: "P", on: "E", name: "L" };
const curve = (formula: string) => ({ kind: "curve", formula, name: "E" });
test("a corner has no tangent, and an inflection meets itself", () => {
  for (const formula of ["abs(x)", "max(0,x)"])
    refused([curve(formula), on(0, "P"), touch], /no tangent at P/);
  near(at([curve("x^3"), on(0, "P"), touch, R], "R"), 0, 0);
  near(at([curve("x^3"), on(1, "P"), touch, R], "R"), -2, -8);
  // Next to the tip there is little room on one side, and it is still smooth.
  const tip = -1.8932;
  const tilt = (3 * tip * tip - 2) / (2 * Math.sqrt(tip ** 3 - 2 * tip + 3));
  const { shapes } = construct([E, on(tip, "P"), touch]);
  const [x, y, x2, y2] = ["x", "y", "x2", "y2"].map((key) =>
    Number(shapes[2][key]),
  );
  assert.ok(Math.abs((y2 - y) / (x2 - x) / tilt - 1) < 1e-4);
  // Its next crossing is thousands of units away.
  refused([E, on(tip, "P"), touch, R], /again nearby/);
});
test("huge numbers are refused at once", () => {
  const started = Date.now();
  refused([curve("x"), on(1e15, "P"), on(2e15, "Q"), L, R], /too far to draw/);
  refused([curve("exp(x)"), on(21, "P"), touch], /too far to draw/);
  assert.ok(Date.now() - started < 200);
});
test("the frame holds the curve between its points, and passes through them", () => {
  const bowl = plane([curve("x^2-1"), on(-1, "P"), on(1, "Q")]);
  assert.ok(bowl.y[0] < -1);
  const spike = "exp(-10000*(x-0.017)^2)";
  const drawn = plane([curve(spike), on(0.017, "P"), on(1, "Q")]);
  const shape = drawn.shapes[0];
  assert.ok(shape.kind === "curve");
  const top = Math.max(
    ...sampleWhole(shape.at, -2, 2, drawn.marks).map(({ y }) => y),
  );
  assert.ok(top > 0.999);
});
test("a scene keeps its frame over several steps", () => {
  const base = [E, P, on(1, "Q", true), L];
  const wide = plane([...base, R, S], base);
  const later = plane(base, base, [...base, R, S], base);
  assert.deepEqual([later.x, later.y], [wide.x, wide.y]);
});

test("a tangent on the axis is upright only at the tip of a curve", () => {
  const both = (formula: string) => ({ ...curve(formula), mirror: true });
  const lineOf = (formula: string, x: number) =>
    construct([both(formula), on(x, "P"), touch]).shapes[2];
  assert.equal(lineOf("sqrt(x)", 0).x2, 0);
  assert.equal(lineOf("sqrt(1-x^2)", 1).x2, 1);
  const flat = lineOf("x^2", 0);
  assert.deepEqual([flat.x2, Math.abs(Number(flat.y2)) < 1e-9], [1, true]);
  for (const formula of ["abs(x)", "x*sqrt(x)"])
    refused([both(formula), on(0, "P"), touch], /no tangent at P/);
});
test("two crossings close in x stay two", () => {
  const steep = [curve("(1000*x)^3"), on(0.0003, "P"), touch, R];
  near(at(steep, "R"), -0.0006, -0.216);
});
