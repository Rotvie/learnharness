/** Drawings the voice tutor asks for: a plane, bars or a diagram. The tutor's
 * model writes the arguments, so everything here is read defensively: a bad
 * shape is dropped and a drawing with nothing left is null. */
import {
  construct,
  ConstructionError,
  edges,
  round,
  type Construction,
} from "./construction";
import { compileExpression } from "./expression";

export type Tone = "main" | "second" | "muted";
export interface Point {
  x: number;
  y: number;
}
export type Shape = {
  label: string;
  tone: Tone;
  dashed: boolean;
  /** The same figure has the same key in the next drawing. */
  key: string;
} & (
  | { kind: "curve"; at: (x: number) => number; mirror: boolean }
  | { kind: "area"; at: (x: number) => number; from: number; to: number }
  | { kind: "arrow" | "segment"; from: Point; to: Point }
  /** Goes on past both points, to the end of the drawing. */
  | { kind: "line"; from: Point; to: Point }
  | { kind: "point"; at: Point }
  /** Where a matrix takes the unit circle: a circle, an ellipse or a segment. */
  | { kind: "image"; points: Point[] }
  | {
      kind: "cloud";
      center: Point;
      points: Point[];
      /** Where each point lands when projected on a line through the center. */
      feet: Point[] | null;
      /** Unit direction of that line. */
      onto: Point | null;
    }
);
export interface Plane {
  kind: "plane";
  shapes: Shape[];
  x: [number, number];
  y: [number, number];
  xLabel: string;
  yLabel: string;
  /** Same scale on both axes, so angles and circles look as they are. */
  equal: boolean;
  /** Figures already on the board before this drawing. */
  kept: boolean[];
  /** Where the points of a construction are, to draw its curves through them. */
  marks: number[];
  points: Construction["points"];
}
export interface Bars {
  kind: "bars";
  items: { label: string; value: number; before: number | null }[];
  /** Largest and smallest value drawn, always around zero. */
  high: number;
  low: number;
  unit: string;
}
/** Steps in order. Going around, the last one leads back to the first. */
export interface Flow {
  kind: "flow";
  steps: string[];
  /** Words on each arrow; the last one belongs to the way back. */
  links: string[];
  loop: boolean;
}
export type Visual = Plane | Bars | Flow;

const LIMITS = { shapes: 8, bars: 8, steps: 6, label: 60 };
const CLOUD_POINTS = 48;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(record) : [];
/** Models sometimes write numbers as text. */
const number = (value: unknown): number | null => {
  const parsed =
    typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof parsed === "number" &&
    Number.isFinite(parsed) &&
    Math.abs(parsed) < 1e9
    ? parsed
    : null;
};
const label = (value: unknown) =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, LIMITS.label)
    : "";
const tone = (value: unknown): Tone =>
  value === "second" || value === "muted" ? value : "main";
const point = (x: unknown, y: unknown): Point | null => {
  const [a, b] = [number(x), number(y)];
  return a === null || b === null ? null : { x: a, y: b };
};

/** The same scattered points every time, with exactly zero mean, unit variance
 * and no correlation, so the drawn spread and angle are the ones asked for. */
export function standardCloud(seed: number, count = CLOUD_POINTS): Point[] {
  let state = (seed + 1) * 0x9e3779b9;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const centered = (values: number[]) => {
    const middle = mean(values);
    return values.map((value) => value - middle);
  };
  const unit = (values: number[]) => {
    const size = Math.sqrt(mean(values.map((value) => value * value)));
    return values.map((value) => value / size);
  };
  const xs = unit(centered(Array.from({ length: count }, normal)));
  const raw = centered(Array.from({ length: count }, normal));
  const shared = mean(raw.map((value, index) => value * xs[index]));
  const ys = unit(raw.map((value, index) => value - shared * xs[index]));
  return xs.map((x, index) => ({ x, y: ys[index] }));
}

/** `seed`: how many clouds came before it, so the first one is the same in
 * every drawing and a later board can move the points already seen. */
function readShape(raw: Record<string, unknown>, seed: number): Shape | null {
  const base = {
    label: label(raw.label),
    tone: tone(raw.tone),
    dashed: raw.dashed === true,
    key: JSON.stringify([
      raw.kind,
      raw.formula,
      raw.mirror === true,
      raw.matrix,
      ...[raw.x, raw.y, raw.x2, raw.y2].map((value) => {
        const known = number(value);
        return known === null ? null : Number(known.toFixed(6));
      }),
      ...(raw.kind === "cloud"
        ? [
            seed,
            raw.spread_long,
            raw.spread_short,
            raw.angle,
            raw.project_angle,
          ]
        : []),
    ]),
  };
  if (raw.kind === "curve" || raw.kind === "area") {
    const at = compileExpression(String(raw.formula ?? ""));
    if (!at) return null;
    if (raw.kind === "curve")
      return { ...base, kind: "curve", at, mirror: raw.mirror === true };
    const [from, to] = [number(raw.x), number(raw.x2)];
    if (from === null || to === null || from === to) return null;
    return {
      ...base,
      kind: "area",
      at,
      from: Math.min(from, to),
      to: Math.max(from, to),
    };
  }
  if (raw.kind === "arrow" || raw.kind === "segment" || raw.kind === "line") {
    const from = point(raw.x ?? 0, raw.y ?? 0);
    const to = point(raw.x2, raw.y2);
    if (!from || !to || (from.x === to.x && from.y === to.y)) return null;
    return { ...base, kind: raw.kind, from, to };
  }
  if (raw.kind === "image") {
    const entries = (Array.isArray(raw.matrix) ? raw.matrix.flat() : []).map(
      number,
    );
    if (entries.length !== 4 || entries.some((entry) => entry === null))
      return null;
    const [a, b, c, d] = entries as number[];
    return {
      ...base,
      kind: "image",
      points: Array.from({ length: SAMPLES + 1 }, (_, index) => {
        const turn = (2 * Math.PI * index) / SAMPLES;
        const [x, y] = [Math.cos(turn), Math.sin(turn)];
        return { x: a * x + b * y, y: c * x + d * y };
      }),
    };
  }
  if (raw.kind === "point") {
    const at = point(raw.x, raw.y);
    return at && { ...base, kind: "point", at };
  }
  if (raw.kind === "cloud") {
    const center = point(raw.x ?? 0, raw.y ?? 0);
    if (!center) return null;
    const long = Math.abs(number(raw.spread_long) ?? 2) || 0.01;
    const short = Math.abs(number(raw.spread_short) ?? long) || 0.01;
    const turn = ((number(raw.angle) ?? 0) * Math.PI) / 180;
    const points = standardCloud(seed).map(({ x, y }) => ({
      x: center.x + long * x * Math.cos(turn) - short * y * Math.sin(turn),
      y: center.y + long * x * Math.sin(turn) + short * y * Math.cos(turn),
    }));
    const target = number(raw.project_angle);
    const onto =
      target === null
        ? null
        : {
            x: Math.cos((target * Math.PI) / 180),
            y: Math.sin((target * Math.PI) / 180),
          };
    const feet = onto
      ? points.map(({ x, y }) => {
          const along = (x - center.x) * onto.x + (y - center.y) * onto.y;
          return { x: center.x + along * onto.x, y: center.y + along * onto.y };
        })
      : null;
    return { ...base, kind: "cloud", center, points, feet, onto };
  }
  return null;
}

export const SAMPLES = 120;
export const sample = (
  at: (x: number) => number,
  from: number,
  to: number,
): Point[] =>
  Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const x = from + ((to - from) * index) / SAMPLES;
    return { x, y: at(x) };
  });
/** Closer together around the marked points, so the curve passes through them,
 * and where it begins or ends, so its two branches meet. */
export const sampleWhole = (
  at: (x: number) => number,
  from: number,
  to: number,
  marks: number[] = [],
): Point[] =>
  [
    ...sample(at, from, to),
    ...[...edges(at, from, to), ...marks].flatMap((center) =>
      Array.from({ length: 17 }, (_, index) => {
        const step = (index - 8) / 8;
        const x =
          center + (Math.sign(step) * step ** 2 * 3 * (to - from)) / SAMPLES;
        return { x, y: at(x) };
      }).filter(({ x, y }) => x >= from && x <= to && Number.isFinite(y)),
    ),
  ].sort((a, b) => a.x - b.x);

/** Holds every value with some air. A few extreme ones (log near zero, a pole)
 * must not flatten the rest. */
function span(values: number[], pad: number): [number, number] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return [-1, 1];
  const low = sorted[0];
  const high = sorted[sorted.length - 1];
  const air = (high - low || Math.abs(high) || 1) * pad;
  return [low - air, high + air];
}
const trimmed = (values: number[]) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * 0.04);
  const inner = sorted.slice(cut, sorted.length - cut || undefined);
  if (!inner.length) return sorted;
  const reach = (inner[inner.length - 1] - inner[0]) * 1.5;
  const [low, high] = [inner[0] - reach, inner[inner.length - 1] + reach];
  return sorted.filter((value) => value >= low && value <= high);
};

/** One drawing is read by the report, the call and the screen: solved once. */
const solved = new WeakMap<object, Construction>();
function solve(shapes: unknown): Construction {
  const known = Array.isArray(shapes) ? solved.get(shapes) : undefined;
  if (known) return known;
  const built = construct(list(shapes).slice(0, LIMITS.shapes));
  if (Array.isArray(shapes)) solved.set(shapes, built);
  return built;
}

/** A curve that is part of a circle or an ellipse: its square is a parabola that
 * opens downwards. y² = x³ + ax + b, also drawn mirrored, is not. */
function isRound(at: (x: number) => number, [from, to]: [number, number]) {
  const seen = sample(at, from, to).filter(({ y }) => Number.isFinite(y));
  if (seen.length < 5) return false;
  const [a, b, c] = [seen[0], seen[seen.length >> 1], seen[seen.length - 1]];
  const slope = (one: Point, two: Point) =>
    (two.y ** 2 - one.y ** 2) / (two.x - one.x);
  const bend = (slope(b, c) - slope(a, b)) / (c.x - a.x);
  const size = Math.max(...seen.map(({ y }) => y ** 2));
  return (
    bend < -1e-9 &&
    seen.every(
      ({ x, y }) =>
        Math.abs(
          a.y ** 2 +
            slope(a, b) * (x - a.x) +
            bend * (x - a.x) * (x - b.x) -
            y ** 2,
        ) <
        1e-6 * size,
    )
  );
}
/** y = 2x, drawn as a curve: the direction of a vector, for one. */
function isStraight(at: (x: number) => number, [from, to]: [number, number]) {
  const seen = sample(at, from, to);
  const [first, last] = [seen[0], seen[seen.length - 1]];
  const slope = (last.y - first.y) / (last.x - first.x);
  const size = Math.max(1, Math.abs(first.y), Math.abs(last.y));
  return seen.every(
    ({ x, y }) => Math.abs(first.y + slope * (x - first.x) - y) < 1e-6 * size,
  );
}
/** Whether both axes share one scale, so a circle is round and a right angle
 * looks right. The graph of a function is easier to read filling the space. */
function sameScale(
  shapes: Shape[],
  x: [number, number],
  y: [number, number],
): boolean {
  if (shapes.some(({ kind }) => kind === "cloud" || kind === "image"))
    return true;
  const curves = shapes.filter((shape) => shape.kind === "curve");
  const area = shapes.some(({ kind }) => kind === "area");
  if (!curves.length && !area) return true;
  const whole = (one: (typeof curves)[number]) =>
    one.mirror ||
    curves.some(
      (other) =>
        other !== one &&
        sample(one.at, x[0], x[1]).every(({ x, y }) => {
          const below = other.at(x);
          return Number.isFinite(y)
            ? Math.abs(below + y) < 1e-9
            : !Number.isFinite(below);
        }),
    );
  if (curves.some((shape) => whole(shape) && isRound(shape.at, x))) return true;
  const tall = (y[1] - y[0]) / (x[1] - x[0]);
  return (
    !area &&
    shapes.some(({ kind }) => kind === "arrow") &&
    curves.every((shape) => isStraight(shape.at, x)) &&
    tall < 3 &&
    tall > 1 / 3
  );
}

function readPlane(
  raw: Record<string, unknown>,
  before: Plane | null,
): Plane | null {
  const built = solve(raw.shapes);
  const shapes = built.shapes
    .map((shape, index, all) =>
      readShape(
        shape,
        all.slice(0, index).filter(({ kind }) => kind === "cloud").length,
      ),
    )
    .filter((shape) => shape !== null);
  // Whole or not at all: the tutor must not speak of a line nobody sees.
  if (built.exact && shapes.length < built.shapes.length)
    throw new ConstructionError(
      "one of the shapes could not be read, or is too large to draw",
    );
  if (!shapes.length) return null;
  const marks = built.exact ? built.points.map(({ at }) => at.x) : [];
  const fixed: Point[] = shapes.flatMap((shape) =>
    shape.kind === "arrow" || shape.kind === "segment"
      ? [shape.from, shape.to]
      : shape.kind === "point"
        ? [shape.at]
        : shape.kind === "cloud"
          ? [...shape.points, ...(shape.feet ?? [])]
          : shape.kind === "image"
            ? shape.points
            : [],
  );
  const curved = shapes.some(
    (shape) => shape.kind === "curve" || shape.kind === "area",
  );
  const [from, to] = [number(raw.x_from), number(raw.x_to)];
  const areas = shapes.flatMap((shape) =>
    shape.kind === "area" ? [shape.from, shape.to] : [],
  );
  const xs = [...fixed.map(({ x }) => x), ...areas];
  // A point at the very end of the axis would be cut in half.
  const edge = 0.05 * ((to ?? 0) - (from ?? 0));
  const x: [number, number] =
    from !== null && to !== null && from < to
      ? [
          Math.min(from, ...areas, ...fixed.map((at) => at.x - edge)),
          Math.max(to, ...areas, ...fixed.map((at) => at.x + edge)),
        ]
      : curved && !xs.length
        ? [-3, 3]
        : span(curved ? xs : [0, ...xs], built.exact ? 0.35 : 0.12);
  // A construction is about its points: a steep curve must not shrink them, but
  // what the curve does between them, and near their height, is part of it.
  const near = built.exact && fixed.length > 1;
  const inner = [
    Math.min(...fixed.map((at) => at.x)),
    Math.max(...fixed.map((at) => at.x)),
  ];
  const reach = 1.5 * Math.max(...fixed.map((at) => Math.abs(at.y)));
  const heights = shapes.flatMap((shape) => {
    if (shape.kind === "area")
      return [
        0,
        ...trimmed(sample(shape.at, shape.from, shape.to).map(({ y }) => y)),
      ];
    if (shape.kind !== "curve") return [];
    const seen = near
      ? [
          ...trimmed(sample(shape.at, inner[0], inner[1]).map((at) => at.y)),
          ...sample(shape.at, x[0], x[1])
            .map((at) => at.y)
            .filter((y) => Math.abs(y) <= reach),
        ]
      : trimmed(sample(shape.at, x[0], x[1]).map((at) => at.y));
    return shape.mirror ? seen.flatMap((y) => [y, -y]) : seen;
  });
  const ys = [...fixed.map((at) => at.y), ...(near ? [0] : []), ...heights];
  if (!ys.some(Number.isFinite)) return null;
  const y = span(curved ? ys : [0, ...ys], near ? 0.08 : 0.12);
  const plane: Plane = {
    kind: "plane",
    shapes,
    x,
    y,
    xLabel: label(raw.x_label),
    yLabel: label(raw.y_label),
    equal: sameScale(shapes, x, y),
    kept: shapes.map(() => false),
    marks,
    points: built.points,
  };
  // The same scene, one step further: it stays where it was and only grows.
  const known = new Set(before?.shapes.map(({ key }) => key));
  const kept = shapes.map(({ key }) => known.has(key));
  if (
    !before ||
    before.equal !== plane.equal ||
    kept.filter(Boolean).length < 2
  )
    return plane;
  const join = (one: [number, number], two: [number, number]) =>
    [Math.min(one[0], two[0]), Math.max(one[1], two[1])] as [number, number];
  return {
    ...plane,
    kept,
    x: join(before.x, plane.x),
    y: join(before.y, plane.y),
  };
}

/** What the tutor is told about its drawing, before it speaks of it. */
export function reportPlane(value: Record<string, unknown>): {
  drawn: boolean;
  text: string;
} {
  try {
    const plane = readPlane(value, null);
    if (!plane)
      return { drawn: false, text: "Not drawn: no shape could be read." };
    const places = plane.points.map(
      ({ name, at }) =>
        `${name.slice(0, LIMITS.label)} = (${round(at.x)}, ${round(at.y)}), ${Math.abs(at.y) < 1e-9 ? "on" : at.y > 0 ? "above" : "below"} the x axis.`,
    );
    // Without this the tutor would call perpendicular what does not look so.
    const scale = plane.equal
      ? "Angles and circles look true."
      : "The axes have different scales: do not point at angles, lengths or circles.";
    return { drawn: true, text: ["Drawn.", scale, ...places].join(" ") };
  } catch (error) {
    if (!(error instanceof ConstructionError)) throw error;
    return {
      drawn: false,
      text: `Not drawn: ${error.message}. The board did not change.`,
    };
  }
}

function readBars(raw: Record<string, unknown>): Bars | null {
  const items = list(raw.items)
    .slice(0, LIMITS.bars)
    .flatMap((item) => {
      const value = number(item.value);
      return value === null
        ? []
        : [{ label: label(item.label), value, before: number(item.before) }];
    });
  if (!items.length) return null;
  const values = items.flatMap(({ value, before }) => [value, before ?? 0]);
  // "33 %" reads well together; "2.33bits" does not.
  const unit = label(raw.unit)
    .slice(0, 8)
    .replace(/^(?=\p{L}{2})/u, " ");
  const high = Math.max(0, ...values);
  return {
    kind: "bars",
    items,
    // A share of a whole is drawn against the whole.
    high: unit === "%" && high <= 100 ? 100 : high,
    low: Math.min(0, ...values),
    unit,
  };
}

function readFlow(raw: Record<string, unknown>): Flow | null {
  const words = (value: unknown) =>
    (Array.isArray(value) ? value : []).slice(0, LIMITS.steps).map(label);
  const steps = words(raw.steps).filter(Boolean);
  if (steps.length < 2) return null;
  return {
    kind: "flow",
    steps,
    links: words(raw.links),
    loop: raw.loop === true && steps.length > 2,
  };
}

/** `before`: the drawing it may continue, already read. */
export function readVisual(
  value: unknown,
  before: Visual | null = null,
): Visual | null {
  const raw = record(value);
  if (raw.tool === "draw_plane") {
    try {
      return readPlane(raw, before?.kind === "plane" ? before : null);
    } catch (error) {
      if (error instanceof ConstructionError) return null;
      throw error;
    }
  }
  if (raw.tool === "draw_bars") return readBars(raw);
  if (raw.tool === "draw_flow") return readFlow(raw);
  return null;
}

/** One drawing of a call, with the scene that the ones before it built up. */
export const readSequence = (values: unknown[]): Visual | null =>
  values
    .slice(-LIMITS.steps)
    .reduce<Visual | null>((before, value) => readVisual(value, before), null);

/** Round axis marks: about `count` of them, at 1, 2 or 5 times a power of ten. */
export function ticks([low, high]: [number, number], count = 4): number[] {
  const rough = (high - low) / count;
  if (!(rough > 0)) return [];
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step =
    ([1, 2, 5, 10].find((multiple) => multiple * power >= rough) ?? 10) * power;
  const marks: number[] = [];
  for (let n = Math.ceil(low / step); n * step <= high; n++)
    marks.push(Number((n * step).toPrecision(10)));
  return marks;
}
export const shortNumber = (value: number) =>
  String(Number(value.toPrecision(3))).replace("-", "−");

/** Diagram positions: down a column, or around a circle for a loop. */
export interface FlowLayout {
  height: number;
  boxes: { x: number; y: number; width: number; height: number }[];
}
const BOX = 44;
export function layoutFlow(
  { steps, loop }: Flow,
  width: number,
  maxHeight: number,
): FlowLayout {
  if (loop) {
    // Five leave two side by side at the bottom, with an arrow between them.
    const box = Math.min(170, width * (steps.length === 5 ? 0.31 : 0.36));
    const height = Math.min(maxHeight, 150 + steps.length * 36);
    return {
      height,
      boxes: steps.map((_, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / steps.length;
        return {
          x: width / 2 + (width / 2 - box / 2) * Math.cos(angle),
          y: height / 2 + (height / 2 - BOX / 2) * Math.sin(angle),
          width: box,
          height: BOX,
        };
      }),
    };
  }
  // Never closer than an arrow needs, even if the board then scrolls.
  const step = Math.max(
    BOX + 22,
    Math.min(BOX + 40, (maxHeight - BOX) / (steps.length - 1)),
  );
  return {
    height: BOX + (steps.length - 1) * step,
    boxes: steps.map((_, index) => ({
      x: width / 2,
      y: BOX / 2 + index * step,
      width: Math.min(280, width - 8),
      height: BOX,
    })),
  };
}
/** Where a line from the center of a box towards a point leaves the box. */
export function boxEdge(
  box: FlowLayout["boxes"][number],
  towards: Point,
  gap = 0,
): Point {
  const [dx, dy] = [towards.x - box.x, towards.y - box.y];
  const reach = Math.min(
    dx ? (box.width / 2 + gap) / Math.abs(dx) : Infinity,
    dy ? (box.height / 2 + gap) / Math.abs(dy) : Infinity,
  );
  return Number.isFinite(reach)
    ? { x: box.x + dx * reach, y: box.y + dy * reach }
    : { x: box.x, y: box.y };
}
