import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Easing, Text, View } from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  Path,
  Rect,
} from "react-native-svg";
import {
  boxEdge,
  layoutFlow,
  sample,
  sampleWhole,
  shortNumber,
  ticks,
  type Bars,
  type Flow,
  type Plane,
  type Point,
  type Shape,
  type Tone,
  type Visual,
} from "../lib/visual";
import { colors, fonts, plot } from "../theme";
import { InlineMath, inlineMathWidth } from "./Math";

const INK: Record<Tone, string> = {
  main: plot.main,
  second: plot.second,
  muted: colors.muted,
};
const LABEL = 15;
const SWATCH = 19;
const DRAW_MS = 1100;

/** 0 → 1 while the drawing comes in, and 1 at once with Reduce Motion. */
function useDrawing(animate: boolean): number {
  const [progress, setProgress] = useState(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    let stopped = false;
    const ease = Easing.inOut(Easing.cubic);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (stopped) return;
      if (reduced) {
        setProgress(1);
        return;
      }
      const from = Date.now();
      const step = () => {
        const passed = Math.min(1, (Date.now() - from) / DRAW_MS);
        setProgress(ease(passed));
        if (passed < 1) frame = requestAnimationFrame(step);
      };
      step();
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [animate]);
  return progress;
}

const FOCUS_MS = 220;
/** The rest of the drawing steps back but can still be read. */
const BACK = 0.6;
interface Light {
  /** 0 → 1 as this figure is pointed at. */
  lit: number;
  /** How much of its ink it keeps while another one is. */
  ink: number;
}
/** Passes the light from one figure to the next, at once with Reduce Motion. */
function useLights(count: number, focus: number[]): Light[] {
  const target = focus.join();
  const [levels, setLevels] = useState<Light[]>([]);
  const now = useRef(levels);
  useEffect(() => {
    const on = new Set(target ? target.split(",").map(Number) : []);
    const to = Array.from(
      { length: count },
      (_, index): Light => ({
        lit: on.has(index) ? 1 : 0,
        ink: on.size && !on.has(index) ? 1 - BACK : 1,
      }),
    );
    const from = to.map((_, index) => now.current[index] ?? { lit: 0, ink: 1 });
    if (
      from.every(({ lit, ink }, at) => lit === to[at].lit && ink === to[at].ink)
    )
      return;
    let frame = 0;
    let stopped = false;
    const show = (part: number) => {
      now.current = to.map((end, index) => ({
        lit: from[index].lit + (end.lit - from[index].lit) * part,
        ink: from[index].ink + (end.ink - from[index].ink) * part,
      }));
      setLevels(now.current);
    };
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (stopped) return;
      if (reduced) {
        show(1);
        return;
      }
      const start = Date.now();
      const step = () => {
        const part = Math.min(1, (Date.now() - start) / FOCUS_MS);
        show(part);
        if (part < 1) frame = requestAnimationFrame(step);
      };
      step();
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [count, target]);
  return Array.from(
    { length: count },
    (_, index) => levels[index] ?? { lit: 0, ink: 1 },
  );
}
const NOTHING: number[] = [];

export const VisualView = memo(function VisualView({
  visual,
  animate = false,
  maxHeight = 340,
  background = colors.background,
  focus = NOTHING,
}: {
  visual: Visual;
  animate?: boolean;
  maxHeight?: number;
  /** What it is drawn on: labels over a line cover it with this. */
  background?: string;
  /** The figures being talked about, by their index. */
  focus?: number[];
}) {
  const [width, setWidth] = useState(0);
  return (
    <View
      style={{ width: "100%", marginVertical: 8 }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0 &&
        (visual.kind === "plane" ? (
          <PlaneView
            background={background}
            plane={visual}
            width={width}
            maxHeight={maxHeight}
            animate={animate}
            focus={focus}
          />
        ) : visual.kind === "bars" ? (
          <BarsView
            bars={visual}
            width={width}
            animate={animate}
            focus={focus}
          />
        ) : (
          <FlowView
            background={background}
            flow={visual}
            width={width}
            maxHeight={maxHeight}
            animate={animate}
            focus={focus}
          />
        ))}
    </View>
  );
});

/** Words and formulas of a label: "ordenar por $\\lambda$". */
const pieces = (text: string) =>
  text
    .split(/\$+([^$]+)\$+/)
    .map((value, index) => ({ value, math: index % 2 === 1 }))
    .filter(({ value }) => value.trim());
const plain = (text: string) => text.replace(/\$/g, "");
const labelWidth = (text: string) =>
  pieces(text).reduce(
    (sum, { value, math }) =>
      sum + (math ? inlineMathWidth(value, LABEL + 3) + 5 : value.length * 7.4),
    0,
  );
function Label({
  text,
  color,
  swatch,
}: {
  text: string;
  color: string;
  /** Ties the label to its line when several are drawn. */
  swatch?: string;
}) {
  const parts = pieces(text);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      {swatch && (
        <View
          style={{
            width: SWATCH - 5,
            height: 3,
            borderRadius: 2,
            backgroundColor: swatch,
          }}
        />
      )}
      {parts.map(({ value, math }, index) =>
        math ? (
          <InlineMath
            key={index}
            tex={value}
            fontSize={LABEL + 3}
            color={color}
            standalone
          />
        ) : (
          <Text
            key={index}
            numberOfLines={2}
            style={{
              flexShrink: 1,
              fontFamily: fonts.prose,
              fontSize: LABEL,
              color,
            }}
          >
            {value.trim()}
          </Text>
        ),
      )}
    </View>
  );
}

function arrowHead(from: Point, to: Point, size = 9): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const wing = (turn: number) =>
    `${to.x - size * Math.cos(angle + turn)} ${to.y - size * Math.sin(angle + turn)}`;
  return `M${to.x} ${to.y}L${wing(0.42)}L${wing(-0.42)}Z`;
}
const between = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const dots = (points: Point[], radius: number) =>
  points
    .map(
      ({ x, y }) =>
        `M${(x - radius).toFixed(1)} ${y.toFixed(1)}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0`,
    )
    .join("");
/** Breaks where the curve leaves the plot or is undefined. */
function trace(points: Point[], height: number): string {
  let pen = false;
  let path = "";
  for (const { x, y } of points) {
    if (!Number.isFinite(y) || y < -height || y > 2 * height) {
      pen = false;
      continue;
    }
    path += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  }
  return path;
}

interface Box {
  x: number;
  y: number;
  width: number;
}
const LINE = 20;
/** Puts each label at the place near its shape that covers the least. */
function placeLabels(
  wanted: { size: number; spots: Point[] }[],
  ink: Point[],
  width: number,
  height: number,
): (Box | null)[] {
  const taken: Box[] = [];
  return wanted.map(({ size, spots }) => {
    if (!size) return null;
    const fit = ({ x, y }: Point): Box => ({
      x: Math.max(2, Math.min(width - size - 2, x)),
      y: Math.max(0, Math.min(height - LINE, y)),
      width: size,
    });
    const cost = (box: Box) =>
      ink.filter(
        ({ x, y }) =>
          x > box.x - 3 &&
          x < box.x + box.width + 3 &&
          y > box.y - 1 &&
          y < box.y + LINE + 1,
      ).length +
      1000 *
        taken.filter(
          (other) =>
            box.x < other.x + other.width + 6 &&
            other.x < box.x + box.width + 6 &&
            Math.abs(box.y - other.y) < LINE,
        ).length;
    const box = spots
      .map(fit)
      .reduce((best, next) => (cost(next) < cost(best) ? next : best));
    taken.push(box);
    return box;
  });
}
/** A straight line as points, so labels can keep off it. */
const along = ([from, to]: Point[]) =>
  Array.from({ length: 25 }, (_, index) => between(from, to, index / 24));

function PlaneView({
  plane,
  width,
  maxHeight,
  animate,
  background,
  focus,
}: {
  focus: number[];
  background: string;
  plane: Plane;
  width: number;
  maxHeight: number;
  animate: boolean;
}) {
  const progress = useDrawing(animate);
  const lights = useLights(plane.shapes.length, focus);
  const scene = useMemo(() => {
    let { x, y } = plane;
    let height = Math.min(maxHeight, width * 0.72);
    if (plane.equal) {
      // One scale for both axes; the spare room is shared on both sides.
      const unit = Math.min(width / (x[1] - x[0]), maxHeight / (y[1] - y[0]));
      height = Math.max(
        Math.min(maxHeight, width * 0.55),
        unit * (y[1] - y[0]),
      );
      const [midX, midY] = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2];
      x = [midX - width / unit / 2, midX + width / unit / 2];
      y = [midY - height / unit / 2, midY + height / unit / 2];
    }
    const place = (point: Point): Point => ({
      x: ((point.x - x[0]) / (x[1] - x[0])) * width,
      y: height - ((point.y - y[0]) / (y[1] - y[0])) * height,
    });
    const origin = place({ x: 0, y: 0 });
    const axis = {
      x: Math.max(0.5, Math.min(width - 0.5, origin.x)),
      y: Math.max(0.5, Math.min(height - 0.5, origin.y)),
    };
    const drawn = plane.shapes.map((shape) => {
      if (shape.kind === "curve") {
        const whole = sampleWhole(shape.at, x[0], x[1], plane.marks);
        const below = shape.mirror
          ? trace(
              whole.map(({ x, y }) => place({ x, y: -y })),
              height,
            )
          : "";
        return {
          shape,
          path: trace(whole.map(place), height) + below,
          points: sample(shape.at, x[0], x[1]).map(place),
        };
      }
      if (shape.kind === "area") {
        const inside = (point: Point) => ({
          x: point.x,
          y: Number.isFinite(point.y)
            ? Math.max(0, Math.min(height, point.y))
            : height,
        });
        const points = sample(shape.at, shape.from, shape.to)
          .map(place)
          .map(inside);
        const base = Math.max(0, Math.min(height, origin.y));
        return {
          shape,
          path: `M${points[0].x} ${base}${points.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("")}L${points[points.length - 1].x} ${base}Z`,
          points,
        };
      }
      if (shape.kind === "cloud")
        return {
          shape,
          path: "",
          points: shape.points.map(place),
          feet: shape.feet?.map(place),
          center: place(shape.center),
        };
      if (shape.kind === "point")
        return { shape, path: "", points: [place(shape.at)] };
      if (shape.kind === "image") {
        const points = shape.points.map(place);
        return { shape, path: trace(points, height), points };
      }
      const ends = [place(shape.from), place(shape.to)];
      if (shape.kind !== "line") return { shape, path: "", points: ends };
      const long =
        Math.hypot(ends[1].x - ends[0].x, ends[1].y - ends[0].y) || 1;
      const far = (2 * (width + height)) / long;
      return {
        shape,
        path: "",
        points: [
          between(ends[0], ends[1], -far),
          between(ends[0], ends[1], 1 + far),
        ],
      };
    });
    const several =
      plane.shapes.filter(({ kind }) => kind === "curve" || kind === "image")
        .length > 1;
    const swatches = plane.shapes.map((shape) =>
      several && (shape.kind === "curve" || shape.kind === "image")
        ? INK[shape.tone]
        : undefined,
    );
    const labels = placeLabels(
      drawn.map(({ shape, points }, index) => {
        const size = shape.label
          ? Math.min(
              labelWidth(shape.label) + (swatches[index] ? SWATCH : 0),
              width * 0.6,
            )
          : 0;
        const others = drawn
          .filter((other) => other.shape !== shape)
          .flatMap((other) =>
            other.shape.kind === "curve" ? [other.points] : [],
          );
        return { size, spots: labelSpots(shape, points, size, height, others) };
      }),
      [
        ...along([
          { x: 0, y: axis.y },
          { x: width, y: axis.y },
        ]),
        // The line a cloud is projected on, across the whole drawing.
        ...drawn.flatMap(({ shape, center }) =>
          shape.kind === "cloud" && shape.onto && center
            ? Array.from({ length: 161 }, (_, index) => ({
                x: center.x + shape.onto!.x * (index - 80) * 10,
                y: center.y - shape.onto!.y * (index - 80) * 10,
              }))
            : [],
        ),
        ...drawn.flatMap(({ shape, points }) =>
          shape.kind === "arrow" || shape.kind === "segment"
            ? along(points)
            : shape.kind === "line"
              ? Array.from({ length: 161 }, (_, index) =>
                  between(points[0], points[1], index / 160),
                )
              : shape.kind === "area"
                ? []
                : points,
        ),
      ],
      width,
      height,
    );
    return { x, y, height, place, axis, drawn, labels, swatches };
  }, [plane, width, maxHeight]);
  const { height, axis, drawn, labels } = scene;
  // Shapes first, then the projection moves, then the words.
  const drawing = Math.min(1, progress / 0.6);
  const landing = Math.max(0, Math.min(1, (progress - 0.45) / 0.55));
  const words = Math.max(0, (progress - 0.6) / 0.4);
  /** Figures that were already there do not come in again. */
  const entering = (index: number) => (plane.kept[index] ? 1 : drawing);
  /** Figures that fade in keep fading while they are lit or step back. */
  const shown = (index: number) => entering(index) * lights[index].ink;
  // Vectors alone need no numbers; a circle or a function does.
  const marks =
    !plane.shapes.some(({ kind }) => kind === "curve" || kind === "image") &&
    plane.equal
      ? { x: [], y: [] }
      : { x: ticks(scene.x), y: ticks(scene.y, 3) };
  return (
    <View
      accessible
      accessibilityLabel={`Drawing: ${plane.shapes
        .map((shape) => plain(shape.label))
        .filter(Boolean)
        .join(", ")}`}
    >
      {!!plane.yLabel && <AxisName text={plane.yLabel} />}
      <View style={{ width, height }}>
        <Svg width={width} height={height}>
          <Defs>
            <ClipPath id="reveal">
              <Rect x={0} y={0} width={width * drawing} height={height} />
            </ClipPath>
            <ClipPath id="frame">
              <Rect x={0} y={0} width={width} height={height} />
            </ClipPath>
          </Defs>
          <Line
            x1={0}
            x2={width}
            y1={axis.y}
            y2={axis.y}
            stroke={plot.axis}
            strokeWidth={1}
          />
          <Line
            x1={axis.x}
            x2={axis.x}
            y1={0}
            y2={height}
            stroke={plot.axis}
            strokeWidth={1}
          />
          <G clipPath="url(#frame)">
            {drawn.map(({ shape, path, points, feet, center }, index) => {
              const ink = INK[shape.tone];
              const dash = shape.dashed ? "6 5" : undefined;
              if (shape.kind === "area")
                return (
                  <Path
                    key={index}
                    d={path}
                    fill={ink}
                    opacity={(0.22 + 0.2 * lights[index].lit) * shown(index)}
                  />
                );
              if (shape.kind === "curve" || shape.kind === "image")
                return (
                  <G
                    key={index}
                    clipPath={plane.kept[index] ? undefined : "url(#reveal)"}
                  >
                    <Path
                      d={path}
                      stroke={ink}
                      opacity={lights[index].ink}
                      strokeWidth={2.5 + 2 * lights[index].lit}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray={dash}
                      fill="none"
                    />
                  </G>
                );
              if (shape.kind === "point")
                return (
                  <G key={index} opacity={shown(index)}>
                    <Circle
                      cx={points[0].x}
                      cy={points[0].y}
                      r={5.5 + 8 * lights[index].lit}
                      fill={ink}
                      opacity={0.3 * lights[index].lit}
                    />
                    <Circle
                      cx={points[0].x}
                      cy={points[0].y}
                      r={5.5 + 1.5 * lights[index].lit}
                      fill={ink}
                      stroke={background}
                      strokeWidth={2}
                    />
                  </G>
                );
              if (shape.kind === "cloud") {
                if (!feet || !shape.onto || !center)
                  return (
                    <Path
                      key={index}
                      d={dots(points, 3 + lights[index].lit)}
                      fill={ink}
                      opacity={0.85 * shown(index)}
                    />
                  );
                const reach = width + height;
                return (
                  <G key={index} opacity={lights[index].ink}>
                    <Line
                      x1={center.x - shape.onto.x * reach}
                      y1={center.y + shape.onto.y * reach}
                      x2={center.x + shape.onto.x * reach}
                      y2={center.y - shape.onto.y * reach}
                      stroke={colors.muted}
                      strokeWidth={1}
                      opacity={entering(index)}
                    />
                    <Path
                      d={points
                        .map((from, at) => {
                          const to = between(
                            from,
                            feet[at],
                            plane.kept[index] ? 1 : landing,
                          );
                          return `M${from.x.toFixed(1)} ${from.y.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
                        })
                        .join("")}
                      stroke={colors.border}
                      strokeWidth={1}
                    />
                    <Path
                      d={dots(points, 2.5)}
                      fill={colors.muted}
                      opacity={0.7 * entering(index)}
                    />
                    <Path
                      d={dots(
                        points.map((from, at) =>
                          between(
                            from,
                            feet[at],
                            plane.kept[index] ? 1 : landing,
                          ),
                        ),
                        3 + lights[index].lit,
                      )}
                      fill={ink}
                      opacity={entering(index)}
                    />
                  </G>
                );
              }
              const [from, end] = points;
              const to = between(from, end, Math.max(0.02, entering(index)));
              const long = Math.hypot(end.x - from.x, end.y - from.y);
              return (
                <G key={index} opacity={lights[index].ink}>
                  <Line
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={ink}
                    strokeWidth={
                      (shape.kind === "arrow" ? 3 : 2) + 2 * lights[index].lit
                    }
                    strokeLinecap="round"
                    strokeDasharray={dash}
                  />
                  {shape.kind === "arrow" && (
                    <Path
                      d={arrowHead(
                        from,
                        to,
                        Math.min(13, long * 0.4) + 3 * lights[index].lit,
                      )}
                      fill={ink}
                    />
                  )}
                </G>
              );
            })}
          </G>
        </Svg>
        {labels.map(
          (box, index) =>
            box && (
              <View
                key={index}
                style={{
                  position: "absolute",
                  left: box.x,
                  top: box.y,
                  maxWidth: width * 0.6,
                  opacity: (plane.kept[index] ? 1 : words) * lights[index].ink,
                }}
              >
                <Label
                  text={drawn[index].shape.label}
                  color={colors.text}
                  swatch={scene.swatches[index]}
                />
              </View>
            ),
        )}
        {marks.y
          .filter((value) => value !== 0)
          .map((value) => {
            const top = scene.place({ x: 0, y: value }).y;
            return top > 8 && top < height - 16 ? (
              <Text
                key={`y${value}`}
                style={[
                  tick,
                  {
                    position: "absolute",
                    top: top - 7,
                    paddingHorizontal: 2,
                    backgroundColor: background,
                  },
                  axis.x > width - 40
                    ? { right: width - axis.x + 5 }
                    : { left: axis.x + 5 },
                ]}
              >
                {shortNumber(value)}
              </Text>
            ) : null;
          })}
      </View>
      {marks.x.length > 0 && (
        <View style={{ height: 18 }}>
          {marks.x.map((value) => {
            const left = scene.place({ x: value, y: 0 }).x;
            return left > 10 && left < width - 14 ? (
              <Text
                key={value}
                style={[
                  tick,
                  {
                    position: "absolute",
                    left: left - 24,
                    width: 48,
                    textAlign: "center",
                    top: 3,
                  },
                ]}
              >
                {shortNumber(value)}
              </Text>
            ) : null;
          })}
        </View>
      )}
      {!!plane.xLabel && <AxisName text={plane.xLabel} end />}
    </View>
  );
}
const tick = {
  fontFamily: fonts.mono,
  fontSize: 10,
  lineHeight: 14,
  color: colors.muted,
};
function AxisName({ text, end }: { text: string; end?: boolean }) {
  return (
    <View
      style={{
        alignSelf: end ? "flex-end" : "flex-start",
        marginTop: end ? 4 : 0,
        marginBottom: end ? 0 : 4,
      }}
    >
      {text.includes("$") ? (
        <Label text={text} color={colors.muted} />
      ) : (
        <Text style={[tick, { fontSize: 11 }]}>{plain(text)}</Text>
      )}
    </View>
  );
}
function labelSpots(
  shape: Shape,
  points: Point[],
  size: number,
  height: number,
  others: Point[][],
): Point[] {
  // Around a point, the natural side first.
  const around = ({ x, y }: Point, gap = 10): Point[] => [
    { x: x + gap, y: y - LINE - 4 },
    { x: x + gap, y: y + 4 },
    { x: x - size - gap, y: y - LINE - 4 },
    { x: x - size - gap, y: y + 4 },
    { x: x - size / 2, y: y - LINE - gap },
    { x: x - size / 2, y: y + gap },
  ];
  if (shape.kind === "arrow") {
    const [from, to] = points;
    const long = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const [ux, uy] = [(to.x - from.x) / long, (to.y - from.y) / long];
    return [
      {
        x: to.x + ux * 12 + (ux < -0.3 ? -size : ux < 0.3 ? -size / 2 : 0),
        y: to.y + uy * 14 - LINE / 2,
      },
      ...around(between(from, to, 0.5)),
      ...around(to),
    ];
  }
  if (shape.kind === "segment" || shape.kind === "line")
    return around(between(points[0], points[1], 0.5));
  if (shape.kind === "point") return around(points[0]);
  if (shape.kind === "cloud") {
    const top = Math.min(...points.map(({ y }) => y));
    const low = Math.max(...points.map(({ y }) => y));
    const middle =
      points.reduce((sum, { x }) => sum + x, 0) / points.length - size / 2;
    return [
      { x: middle, y: top - LINE - 6 },
      { x: middle, y: low + 6 },
    ];
  }
  if (shape.kind === "image")
    return [1, 3, 5, 7, 0, 2, 4, 6].flatMap((part) =>
      around(points[Math.floor(((points.length - 1) * part) / 8)], 8),
    );
  const seen = points
    .map((point, index) => ({ ...point, index }))
    .filter(({ y }) => y >= 0 && y <= height);
  if (!seen.length) return [{ x: 8, y: 0 }];
  if (shape.kind === "area") {
    const middle = seen[Math.floor(seen.length / 2)];
    return [
      { x: middle.x - size / 2, y: (middle.y + height) / 2 - LINE },
      { x: middle.x - size / 2, y: middle.y - LINE - 6 },
    ];
  }
  // Where this curve runs farthest from the others: nobody mistakes it there.
  const apart = (index: number) =>
    Math.min(
      height / 3,
      ...others.map((other) => Math.abs(other[index].y - points[index].y)),
    );
  return [0.9, 0.1, 0.8, 0.2, 0.7, 0.3, 0.6, 0.4, 0.5]
    .map((part) => seen[Math.floor((seen.length - 1) * part)])
    .sort((a, b) => apart(b.index) - apart(a.index))
    .slice(0, 5)
    .flatMap((at) => around(at, 8));
}

function BarsView({
  bars,
  width,
  animate,
  focus,
}: {
  focus: number[];
  bars: Bars;
  width: number;
  animate: boolean;
}) {
  const progress = useDrawing(animate);
  const lights = useLights(bars.items.length, focus);
  const range = bars.high - bars.low || 1;
  const zero = (-bars.low / range) * width;
  const compared = bars.items.some(({ before }) => before !== null);
  const bar = (value: number, thick: number, color: string) => {
    const long = (Math.abs(value) / range) * width * progress;
    return (
      <View
        style={{
          marginLeft: value < 0 ? zero - long : zero,
          width: Math.max(value ? 2 : 0, long),
          height: thick,
          backgroundColor: color,
          ...(value < 0
            ? { borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }
            : { borderTopRightRadius: 4, borderBottomRightRadius: 4 }),
        }}
      />
    );
  };
  return (
    <View style={{ gap: 16 }}>
      {bars.items.map((item, index) => (
        <View
          key={index}
          style={{ opacity: lights[index].ink }}
          accessible
          accessibilityLabel={`${plain(item.label)}: ${
            item.before === null ? "" : `${shortNumber(item.before)}, now `
          }${shortNumber(item.value)}${bars.unit}`}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-end",
              gap: 12,
              marginBottom: 5,
            }}
          >
            <View style={{ flex: 1 }}>
              <Label text={item.label} color={colors.text} />
            </View>
            <Text
              style={{
                fontFamily: fonts.mono,
                fontSize: 13,
                color: colors.text,
              }}
            >
              {item.before !== null && (
                <Text style={{ color: colors.muted }}>
                  {shortNumber(item.before)}
                  {bars.unit} →{" "}
                </Text>
              )}
              {shortNumber(item.value)}
              {bars.unit}
            </Text>
          </View>
          {item.before !== null && (
            <View style={{ marginBottom: 2 }}>
              {bar(item.before, 6, colors.faint)}
            </View>
          )}
          {bar(item.value, compared ? 12 : 16, plot.main)}
        </View>
      ))}
    </View>
  );
}

function FlowView({
  flow,
  width,
  maxHeight,
  animate,
  background,
  focus,
}: {
  focus: number[];
  background: string;
  flow: Flow;
  width: number;
  maxHeight: number;
  animate: boolean;
}) {
  const progress = useDrawing(animate);
  const lights = useLights(flow.steps.length, focus);
  const inner = Math.min(width, 520);
  const layout = useMemo(
    () => layoutFlow(flow, inner, maxHeight),
    [flow, inner, maxHeight],
  );
  const arrows = useMemo(
    () =>
      (flow.loop ? flow.steps : flow.steps.slice(1)).map((_, index) => {
        const from = layout.boxes[index];
        const to = layout.boxes[(index + 1) % flow.steps.length];
        const [start, end] = [boxEdge(from, to, 3), boxEdge(to, from, 4)];
        return {
          start,
          end,
          middle: between(start, end, 0.5),
          // Between two boxes side by side there may be no room for words.
          label:
            Math.abs(end.y - start.y) < LINE &&
            Math.abs(end.x - start.x) < labelWidth(flow.links[index] ?? "") + 24
              ? ""
              : (flow.links[index] ?? ""),
        };
      }),
    [flow, layout],
  );
  // Steps and arrows appear in the order they are told.
  const shown = (index: number) =>
    Math.max(0, Math.min(1, progress * (flow.steps.length + 1) - index));
  return (
    <View
      accessible
      accessibilityLabel={`Diagram: ${flow.steps.map(plain).join(", then ")}${
        flow.loop ? ", and back to the start" : ""
      }`}
      style={{ width: inner, height: layout.height, alignSelf: "center" }}
    >
      <Svg width={inner} height={layout.height}>
        {arrows.map(({ start, end }, index) => (
          <G key={index} opacity={shown(index + 0.6)}>
            <Line
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              stroke={colors.muted}
              strokeWidth={1.5}
            />
            <Path d={arrowHead(start, end)} fill={colors.muted} />
          </G>
        ))}
      </Svg>
      {layout.boxes.map((box, index) => (
        <View
          key={index}
          style={{
            position: "absolute",
            left: box.x - box.width / 2,
            top: box.y - box.height / 2,
            width: box.width,
            height: box.height,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 8,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: lights[index].lit > 0.5 ? plot.main : colors.border,
            backgroundColor: colors.surface,
            opacity: shown(index) * lights[index].ink,
          }}
        >
          {flow.steps[index].includes("$") ? (
            <Label text={flow.steps[index]} color={colors.text} />
          ) : (
            <Text
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={{
                fontFamily: fonts.prose,
                fontSize: 16,
                lineHeight: 19,
                textAlign: "center",
                color: colors.text,
              }}
            >
              {plain(flow.steps[index])}
            </Text>
          )}
        </View>
      ))}
      {arrows.map(({ middle, label }, index) =>
        label ? (
          <View
            key={`label${index}`}
            style={{
              position: "absolute",
              top: middle.y - 11,
              opacity: shown(index + 0.6),
              backgroundColor: background,
              paddingHorizontal: 5,
              // Beside a downward arrow; over a slanted one.
              ...(flow.loop
                ? { left: middle.x - labelWidth(label) / 2 - 5 }
                : { left: middle.x + 10 }),
            }}
          >
            <Label text={label} color={colors.muted} />
          </View>
        ) : null,
      )}
    </View>
  );
}
