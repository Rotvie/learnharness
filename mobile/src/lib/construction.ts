/** Exact constructions for the tutor's drawings. The model names what it wants
 * (the line through P and Q, where it meets the curve again, the reflection of
 * that point) and the coordinates are worked out here, never by the model. */
import { compileExpression } from "./expression";
import type { Point } from "./visual";

type Raw = Record<string, unknown>;
type At = (x: number) => number;
interface Curve {
  at: At;
  /** Also drawn below the axis, as in y² = x³ + ax + b. */
  mirror: boolean;
}
interface Line {
  a: Point;
  b: Point;
  /** Points of the curve it was built from: a tangent touches one twice. */
  known: Point[];
}
export interface Construction {
  /** The same shapes, with coordinates in place of references. */
  shapes: Raw[];
  /** Whether anything had to be worked out. */
  exact: boolean;
  points: { name: string; at: Point }[];
}
/** Said to the tutor, so it can ask for something that exists. */
export class ConstructionError extends Error {}
const fail = (reason: string): never => {
  throw new ConstructionError(reason);
};

const REACH = 60;
const STEP = 0.02;
const clean = (value: unknown) =>
  typeof value === "string"
    ? value.replace(/[$\\{}\s]/g, "").toLowerCase()
    : "";
const words = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter(
    (item): item is string => typeof item === "string" && !!clean(item),
  );
const numeric = (value: unknown): number | null => {
  const parsed =
    typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
export const round = (value: number) => {
  const short = Number(value.toFixed(2));
  return String(Object.is(short, -0) ? 0 : short);
};

/** Halves an interval whose ends differ in `test`, down to the change. */
function narrow(test: (x: number) => boolean, from: number, to: number) {
  const start = test(from);
  let [low, high] = [from, to];
  for (let turn = 0; turn < 60; turn++) {
    const middle = (low + high) / 2;
    if (test(middle) === start) low = middle;
    else high = middle;
  }
  return [low, high] as const;
}
/** Where a curve starts or stops existing, from the side where it exists. */
export function edges(at: At, from: number, to: number, steps = 240): number[] {
  const real = (x: number) => Number.isFinite(at(x));
  const found: number[] = [];
  for (let index = 0; index < steps; index++) {
    const a = from + ((to - from) * index) / steps;
    const b = from + ((to - from) * (index + 1)) / steps;
    if (real(a) === real(b)) continue;
    const [low, high] = narrow(real, a, b);
    found.push(real(low) ? low : high);
  }
  return found;
}

const isOn = (curve: Curve, { x, y }: Point, slack: number) => {
  const height = curve.at(x);
  return (
    Math.abs(height - y) <= slack ||
    (curve.mirror && Math.abs(height + y) <= slack)
  );
};
/** The slope at a point, or null at a corner, a jump or a vertical tangent. */
function slope(curve: Curve, { x, y }: Point): number | null {
  const side =
    curve.mirror && y < 0 && Math.abs(curve.at(x) + y) < 1e-6 ? -1 : 1;
  const middle = curve.at(x);
  const across = (h: number) => (curve.at(x + h) - curve.at(x - h)) / (2 * h);
  // On a smooth curve both sides agree better the closer they get.
  const corner = (h: number) =>
    Math.abs(curve.at(x + h) - 2 * middle + curve.at(x - h)) / h;
  // Smaller steps only for a point next to where the curve ends.
  for (let h = 1e-3 * Math.max(1, Math.abs(x)); h > 1e-7; h /= 4) {
    const tilt = (4 * across(h / 2) - across(h)) / 3;
    const finer = (4 * across(h / 4) - across(h / 2)) / 3;
    if (!Number.isFinite(tilt) || !Number.isFinite(finer)) continue;
    const slack = 1e-5 * (1 + Math.abs(finer));
    if (Math.abs(tilt - finer) > slack) continue;
    if (corner(h / 4) > slack && corner(h / 4) > 0.5 * corner(h)) return null;
    return side * finer;
  }
  return null;
}

/** Where the two branches of a mirrored curve meet and turn: the curve exists on
 * one side only, and leaves the axis upright, as a square root does. */
function isTip(curve: Curve, { x, y }: Point): boolean {
  if (!curve.mirror || Math.abs(y) > 1e-6) return false;
  const rise = (h: number) => Math.abs(curve.at(x + h)) / Math.abs(h);
  const sides = [1e-3, -1e-3].filter((h) => Number.isFinite(rise(h)));
  return sides.length === 1 && rise(sides[0] / 4) > 1.5 * rise(sides[0]);
}

/** The crossings of a line and a curve that are not already in `line.known`. */
function crossings(line: Line, curve: Curve): Point[] {
  const { a, b, known } = line;
  if (Math.abs(b.x - a.x) < 1e-9) {
    const height = curve.at(a.x);
    if (!Number.isFinite(height)) return [];
    return (curve.mirror ? [height, -height] : [height])
      .filter((y) => known.every((point) => Math.abs(point.y - y) > 1e-6))
      .map((y) => ({ x: a.x, y }));
  }
  const tilt = (b.y - a.y) / (b.x - a.x);
  const on = (x: number) => a.y + tilt * (x - a.x);
  // Squared for a mirrored curve: one equation holds for both branches.
  const gap = (x: number) =>
    curve.mirror ? curve.at(x) ** 2 - on(x) ** 2 : curve.at(x) - on(x);
  // Dividing by the known crossings leaves only the others, also when the line
  // is a tangent and touches without crossing.
  const rest = (x: number) =>
    known.reduce((value, point) => value / (x - point.x), gap(x));
  const middle = (a.x + b.x) / 2;
  const stops: number[] = [];
  // Off the round numbers, where the known crossings usually are.
  const count = Math.round((2 * REACH) / STEP);
  for (let index = 0; index < count; index++)
    stops.push(middle - REACH + 0.00137 + index * STEP);
  const ends = edges(curve.at, middle - REACH, middle + REACH, 6000);
  stops.push(...ends);
  stops.sort((one, two) => one - two);
  const roots: number[] = [];
  for (let index = 1; index < stops.length; index++) {
    const [from, to] = [stops[index - 1], stops[index]];
    const [left, right] = [rest(from), rest(to)];
    if (!Number.isFinite(left) || !Number.isFinite(right)) continue;
    if (left > 0 === right > 0) continue;
    const [root] = narrow((x) => rest(x) > 0, from, to);
    // A pole changes sign too, without being a crossing.
    if (Math.abs(gap(root)) < 1e-6 * (1 + on(root) ** 2)) {
      // At an inflection the line meets the curve again in the same point.
      const same = known.find(
        (point) =>
          Math.abs(point.x - root) < 1e-4 &&
          Math.abs(point.y - on(root)) < 1e-4,
      );
      roots.push(same ? same.x : root);
    }
  }
  // Where the two branches meet, the curve ends without changing sign.
  for (const end of ends)
    if (
      Math.abs(gap(end)) < 1e-9 &&
      known.every((point) => Math.abs(point.x - end) > 1e-6)
    )
      roots.push(end);
  return roots
    .filter(
      (root, index) =>
        roots.findIndex((other) => Math.abs(other - root) < 1e-6) === index,
    )
    .map((x) => ({ x, y: on(x) }));
}

/** Beyond this nothing can be drawn, and steps of the search stop counting. */
const LARGEST = 1e4;

export function construct(shapes: Raw[]): Construction {
  const curves = new Map<string, Curve>();
  const lines = new Map<string, Line>();
  const points = new Map<string, Point>();
  const named: Construction["points"] = [];
  let exact = false;
  const nameOf = (raw: Raw) => clean(raw.name) || clean(raw.label);
  const find = <T>(from: Map<string, T>, name: string, what: string): T =>
    from.get(clean(name)) ??
    fail(`there is no earlier ${what} named "${name}"`);
  const curveOf = (name: unknown): Curve => {
    if (clean(name)) return find(curves, String(name), "curve");
    if (curves.size === 1) return [...curves.values()][0];
    return fail("say the name of the curve");
  };
  const keep = (raw: Raw, at: Point): Raw => {
    if (Math.abs(at.x) > LARGEST || Math.abs(at.y) > LARGEST)
      return fail(
        `(${round(at.x)}, ${round(at.y)}) is too far to draw: choose other points`,
      );
    const name = nameOf(raw);
    if (name) {
      points.set(name, at);
      named.push({ name: String(raw.name || raw.label), at });
    }
    return { ...raw, kind: "point", x: at.x, y: at.y };
  };
  const used = new Set<string>();
  const resolved = shapes.map((raw, index): Raw => {
    const own = nameOf(raw);
    const referred = shapes.some((other) =>
      [other.on, other.through, other.tangent_at, other.of]
        .flatMap(words)
        .some((name) => clean(name) === own),
    );
    if (own && used.has(own) && referred)
      return fail(`two shapes are named "${String(raw.name || raw.label)}"`);
    used.add(own);
    if (raw.kind === "curve") {
      const at = compileExpression(String(raw.formula ?? ""));
      if (at)
        curves.set(nameOf(raw) || `#${index}`, {
          at,
          mirror: raw.mirror === true,
        });
      return raw;
    }
    if (raw.kind === "point") {
      const x = numeric(raw.x);
      if (!words(raw.on).length) {
        const y = numeric(raw.y);
        return x === null || y === null ? raw : keep(raw, { x, y });
      }
      exact = true;
      const curve = curveOf(raw.on);
      if (x === null) return fail("a point on a curve needs its x");
      const height = curve.at(x);
      if (!Number.isFinite(height))
        return fail(`the curve does not exist at x = ${round(x)}`);
      if (raw.lower === true && !curve.mirror)
        return fail("only a curve with mirror has a lower branch");
      return keep(raw, { x, y: raw.lower === true ? -height : height });
    }
    if (raw.kind === "line") {
      exact = true;
      const through = words(raw.through);
      let line: Line;
      if (words(raw.tangent_at).length) {
        const name = words(raw.tangent_at)[0];
        const at = find(points, name, "point");
        const curve = curveOf(raw.on);
        if (!isOn(curve, at, 1e-6))
          return fail(`${name} is not on the curve: give it with "on"`);
        const tilt = slope(curve, at);
        const upright = isTip(curve, at);
        if (!upright && tilt === null)
          return fail(`the curve has no tangent at ${name}`);
        line = {
          a: at,
          b: upright
            ? { x: at.x, y: at.y + 1 }
            : { x: at.x + 1, y: at.y + (tilt ?? 0) },
          known: [at, at],
        };
      } else {
        if (through.length !== 2)
          return fail("a line needs two points in through, or tangent_at");
        const [a, b] = through.map((name) => find(points, name, "point"));
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-9)
          return fail("a line needs two different points: use tangent_at");
        line = { a, b, known: [a, b] };
      }
      lines.set(nameOf(raw) || `#${index}`, line);
      return {
        ...raw,
        x: line.a.x,
        y: line.a.y,
        x2: line.b.x,
        y2: line.b.y,
      };
    }
    if (raw.kind === "intersection") {
      exact = true;
      const of = words(raw.of);
      const wanted = of.find((name) => lines.has(clean(name)));
      const line = wanted
        ? lines.get(clean(wanted))!
        : lines.size === 1
          ? [...lines.values()][0]
          : fail("say the name of an earlier line in of");
      const curve = curveOf(of.find((name) => name !== wanted));
      for (const at of line.known)
        if (!isOn(curve, at, 1e-6) && isOn(curve, at, 0.3))
          return fail(
            'the line\'s points are only near the curve: give them with "on"',
          );
      const known = line.known.filter((at) => isOn(curve, at, 1e-6));
      const found = crossings({ ...line, known }, curve);
      if (!found.length)
        return fail(
          Math.abs(line.a.x - line.b.x) < 1e-9
            ? "that line is vertical and does not meet the curve again"
            : "that line does not meet the curve again nearby",
        );
      const hint = numeric(raw.x);
      if (found.length > 1 && hint === null)
        return fail(
          `that line meets the curve again at x = ${found
            .slice(0, 6)
            .map(({ x }) => round(x))
            .join(", ")}: add x to choose the nearest one`,
        );
      const near = hint ?? found[0].x;
      const next = found.reduce((best, one) =>
        Math.abs(one.x - near) < Math.abs(best.x - near) ? one : best,
      );
      const spread = Math.abs(line.known[0].x - line.known[1].x);
      const middle = (line.known[0].x + line.known[1].x) / 2;
      if (Math.abs(next.x - middle) > Math.max(9, 5 * spread))
        return fail(
          `it meets the curve again at x = ${round(next.x)}, too far to draw: choose other points`,
        );
      return keep(raw, next);
    }
    if (raw.kind === "reflection") {
      exact = true;
      const at = find(points, words(raw.of)[0] ?? "", "point");
      return keep(raw, { x: at.x, y: at.y === 0 ? 0 : -at.y });
    }
    return raw;
  });
  return { shapes: resolved, exact, points: named };
}
