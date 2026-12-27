/** Drawings the voice tutor asks for: a plane, bars or a diagram. The tutor's
 * model writes the arguments, so everything here is read defensively: a bad
 * shape is dropped and a drawing with nothing left is null. */
import { compileExpression } from "./expression";

export type Tone = "main" | "second" | "muted";
export interface Point {
  x: number;
  y: number;
}
export type Shape = { label: string; tone: Tone; dashed: boolean } & (
  | { kind: "curve"; at: (x: number) => number }
  | { kind: "area"; at: (x: number) => number; from: number; to: number }
  | { kind: "arrow" | "segment"; from: Point; to: Point }
  | { kind: "point"; at: Point }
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
  /** Vectors and clouds need the same scale on both axes to keep angles. */
  equal: boolean;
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
  };
  if (raw.kind === "curve" || raw.kind === "area") {
    const at = compileExpression(String(raw.formula ?? ""));
    if (!at) return null;
    if (raw.kind === "curve") return { ...base, kind: "curve", at };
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
  if (raw.kind === "arrow" || raw.kind === "segment") {
    const from = point(raw.x ?? 0, raw.y ?? 0);
    const to = point(raw.x2, raw.y2);
    if (!from || !to || (from.x === to.x && from.y === to.y)) return null;
    return { ...base, kind: raw.kind, from, to };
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

function readPlane(raw: Record<string, unknown>): Plane | null {
  const shapes = list(raw.shapes)
    .slice(0, LIMITS.shapes)
    .map((shape, index, all) =>
      readShape(
        shape,
        all.slice(0, index).filter(({ kind }) => kind === "cloud").length,
      ),
    )
    .filter((shape) => shape !== null);
  if (!shapes.length) return null;
  const fixed: Point[] = shapes.flatMap((shape) =>
    shape.kind === "arrow" || shape.kind === "segment"
      ? [shape.from, shape.to]
      : shape.kind === "point"
        ? [shape.at]
        : shape.kind === "cloud"
          ? [...shape.points, ...(shape.feet ?? [])]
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
  const x: [number, number] =
    from !== null && to !== null && from < to
      ? [Math.min(from, ...xs), Math.max(to, ...xs)]
      : curved && !xs.length
        ? [-3, 3]
        : span(curved ? xs : [0, ...xs], 0.12);
  const heights = shapes.flatMap((shape) =>
    shape.kind === "curve"
      ? trimmed(sample(shape.at, x[0], x[1]).map(({ y }) => y))
      : shape.kind === "area"
        ? [
            0,
            ...trimmed(
              sample(shape.at, shape.from, shape.to).map(({ y }) => y),
            ),
          ]
        : [],
  );
  const ys = [...fixed.map(({ y }) => y), ...heights];
  if (!ys.some(Number.isFinite)) return null;
  return {
    kind: "plane",
    shapes,
    x,
    y: span(curved ? ys : [0, ...ys], 0.12),
    xLabel: label(raw.x_label),
    yLabel: label(raw.y_label),
    equal: !curved || shapes.some(({ kind }) => kind === "cloud"),
  };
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
  const unit = label(raw.unit).slice(0, 8);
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

export function readVisual(value: unknown): Visual | null {
  const raw = record(value);
  if (raw.tool === "draw_plane") return readPlane(raw);
  if (raw.tool === "draw_bars") return readBars(raw);
  if (raw.tool === "draw_flow") return readFlow(raw);
  return null;
}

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
