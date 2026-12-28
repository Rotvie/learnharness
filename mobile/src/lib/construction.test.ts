import assert from "node:assert/strict";
import { test } from "node:test";
import { construct } from "./construction";
import { readVisual, reportPlane, type Plane, type Shape } from "./visual";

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
  assert.match(reportPlane({ shapes }), reason);
  assert.equal(readVisual({ tool: "draw_plane", shapes }), null);
};
const plane = (shapes: unknown[], before?: unknown) =>
  readVisual({ tool: "draw_plane", shapes }, before) as Plane;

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
    /does not meet the curve again/,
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
  const next = plane([...first, R, S], { tool: "draw_plane", shapes: first });
  assert.deepEqual(next.kept, [true, true, true, true, false, false]);
  assert.ok(
    next.x[0] <= before.x[0] &&
      next.x[1] >= before.x[1] &&
      next.y[0] <= before.y[0],
  );
  // The same names in another example are not the same scene.
  const other = plane([E, on(0, "P"), on(2, "Q"), L], {
    tool: "draw_plane",
    shapes: first,
  });
  assert.ok(other.kept.every((kept) => !kept));
});
test("the tutor is told where things are", () => {
  assert.equal(
    reportPlane({ shapes: [E, P, on(1, "Q", true), L, R] }),
    "Drawn. P = (-1, 2), above the x axis. Q = (1, -1.41), below the x axis. R = (2.91, -4.68), below the x axis.",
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
