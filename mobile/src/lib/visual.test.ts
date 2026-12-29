import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boxEdge,
  layoutFlow,
  readVisual,
  reportPlane,
  standardCloud,
  ticks,
  type Flow,
  type Plane,
} from "./visual";

const plane = (shapes: unknown[], more = {}) =>
  readVisual({ tool: "draw_plane", shapes, ...more }) as Plane | null;
const variance = (values: number[]) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
};
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6);

test("a cloud has exactly the spread and direction asked for", () => {
  const shape = plane([
    { kind: "cloud", spread_long: 2, spread_short: 0.5, angle: 30 },
  ])!.shapes[0];
  assert.ok(shape.kind === "cloud");
  const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  close(variance(shape.points.map(({ x, y }) => x * c + y * s)), 4);
  close(variance(shape.points.map(({ x, y }) => y * c - x * s)), 0.25);
  assert.equal(shape.feet, null);
});
test("projecting keeps the same points and drops them on the line", () => {
  const cloud = { kind: "cloud", spread_long: 2, spread_short: 0.5, angle: 0 };
  const before = plane([cloud])!.shapes[0];
  // Another figure first must not change which points are drawn.
  const after = plane([
    { kind: "arrow", x2: 1, y2: 0 },
    { ...cloud, project_angle: 90 },
  ])!.shapes[1];
  assert.ok(before.kind === "cloud" && after.kind === "cloud" && after.feet);
  assert.deepEqual(after.points, before.points);
  close(variance(after.feet.map(({ y }) => y)), 0.25);
  assert.ok(after.feet.every(({ x }) => Math.abs(x) < 1e-9));
});
test("two clouds in one drawing are different", () => {
  assert.notDeepEqual(standardCloud(0), standardCloud(1));
});
test("bad shapes are dropped and an empty drawing is null", () => {
  assert.equal(
    plane([
      { kind: "curve", formula: "\\frac{x}{2}" },
      { kind: "arrow", x2: "a", y2: 1 },
      { kind: "area", formula: "x", x: 1, x2: 1 },
      { kind: "star" },
      null,
    ]),
    null,
  );
  assert.equal(readVisual({ tool: "draw_plane" }), null);
  assert.equal(
    readVisual({ tool: "draw_bars", items: [{ label: "a" }] }),
    null,
  );
  assert.equal(readVisual({ tool: "draw_flow", steps: ["solo"] }), null);
  assert.equal(readVisual({ tool: "other", shapes: [{}] }), null);
  assert.equal(readVisual("text"), null);
});
test("the plane holds its figures, and a pole does not flatten the rest", () => {
  const vectors = plane([{ kind: "arrow", x2: "3", y2: 4 }])!;
  assert.ok(vectors.equal);
  assert.ok(vectors.x[0] <= 0 && vectors.x[1] > 3 && vectors.y[1] > 4);
  const pole = plane([{ kind: "curve", formula: "1/x" }], {
    x_from: -2,
    x_to: 2,
  })!;
  assert.ok(pole.y[1] < 60 && pole.y[1] > 1);
  const flat = plane([{ kind: "curve", formula: "2" }])!;
  assert.ok(flat.y[1] > flat.y[0]);
});
test("bars are drawn from zero", () => {
  const bars = readVisual({
    tool: "draw_bars",
    items: [
      { label: "a", value: -2 },
      { label: "b", value: "5", before: 7 },
    ],
  });
  assert.ok(bars?.kind === "bars");
  assert.deepEqual([bars.low, bars.high], [-2, 7]);
});
test("steps never overlap, in a column or around a loop", () => {
  for (const loop of [false, true])
    for (let count = 2; count <= 6; count++) {
      const flow = readVisual({
        tool: "draw_flow",
        steps: Array.from({ length: count }, (_, index) => `Paso ${index}`),
        loop,
      }) as Flow;
      const { boxes, height } = layoutFlow(flow, 340, 300);
      boxes.forEach((a, index) => {
        assert.ok(
          a.y - a.height / 2 >= -0.01 && a.y + a.height / 2 <= height + 0.01,
        );
        assert.ok(a.x - a.width / 2 >= -0.01 && a.x + a.width / 2 <= 340.01);
        for (const b of boxes.slice(index + 1))
          assert.ok(
            Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
              Math.abs(a.y - b.y) >= (a.height + b.height) / 2,
            `${count} steps, loop ${loop}`,
          );
      });
    }
});
test("arrows start at the edge of a box, and ticks are round", () => {
  const box = { x: 0, y: 0, width: 100, height: 40 };
  assert.deepEqual(boxEdge(box, { x: 0, y: 200 }), { x: 0, y: 20 });
  assert.deepEqual(ticks([-3, 3], 3), [-2, 0, 2]);
});

test("circles and vectors keep their shape, and functions fill the space", () => {
  const circle = { kind: "curve", formula: "sqrt(1-x^2)", mirror: true };
  const arrow = (x2: number, y2: number, x = 0, y = 0) => ({
    kind: "arrow",
    x,
    y,
    x2,
    y2,
  });
  const equal = (shapes: unknown[], more = {}) => plane(shapes, more)!.equal;
  const wide = { x_from: -3, x_to: 3 };
  assert.ok(equal([circle], wide));
  assert.ok(equal([circle, arrow(2.828, 0), arrow(0, -1.414)], wide));
  assert.ok(
    equal(
      [
        { kind: "curve", formula: "sqrt(2-x^2/4)" },
        { kind: "curve", formula: "-sqrt(2-x^2/4)" },
      ],
      wide,
    ),
  );
  assert.ok(equal([{ kind: "curve", formula: "x/2" }, arrow(2, 1)], wide));
  for (const shapes of [
    [
      { kind: "curve", formula: "sqrt(x^3-2*x+3)", mirror: true, name: "E" },
      { kind: "point", on: "E", x: -1, label: "P" },
      { kind: "point", on: "E", x: 1, label: "Q" },
      { kind: "line", through: ["P", "Q"] },
    ],
    [{ kind: "curve", formula: "(x-1)^2" }, arrow(1, 1, 3, 4)],
    [{ kind: "curve", formula: "exp(-x^2/2)" }],
    [
      { kind: "curve", formula: "x^2" },
      { kind: "point", x: 1, y: 1 },
    ],
    [
      { kind: "curve", formula: "2*x+1" },
      { kind: "point", x: 1, y: 3 },
    ],
    [{ kind: "curve", formula: "50*x" }, arrow(1, 50)],
  ])
    assert.ok(!equal(shapes, wide), JSON.stringify(shapes));
});
test("the tutor is told whether angles can be trusted", () => {
  const curve = (formula: string, mirror = false) =>
    reportPlane({ shapes: [{ kind: "curve", formula, mirror }] }).text;
  assert.match(curve("sqrt(1-x^2)", true), /look true/);
  assert.match(curve("x^2"), /different scales/);
});

test("the image of the circle has the matrix's own size and is drawn true", () => {
  const image = (matrix: unknown) => plane([{ kind: "image", matrix }]);
  const drawn = image([2, 2, -1, 1])!;
  assert.ok(drawn.equal);
  const [shape] = drawn.shapes;
  assert.ok(shape.kind === "image");
  const sizes = shape.points.map(({ x, y }) => Math.hypot(x, y));
  close(Math.max(...sizes), 2 * Math.SQRT2);
  close(Math.min(...sizes), Math.SQRT2);
  const flat = image([
    [3, 0],
    [0, 0],
  ])!.shapes[0];
  assert.ok(flat.kind === "image" && flat.points.every(({ y }) => y === 0));
  assert.equal(image([1, 2, 3]), null);
});
