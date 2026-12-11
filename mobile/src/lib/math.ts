/** TeX → SVG for native transcript math. MathJax runs in JS (Hermes) with the
 * lite DOM adaptor, so no WebView is needed. Output glyphs are inline paths
 * (fontCache "none"): each SVG is self-contained for react-native-svg. */
import { mathjax } from "mathjax-full/js/mathjax.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js";
import "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "mathjax-full/js/input/tex/braket/BraketConfiguration.js";
import "mathjax-full/js/input/tex/cancel/CancelConfiguration.js";
import "mathjax-full/js/input/tex/color/ColorConfiguration.js";
import "mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js";
import "mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js";
import "mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js";

export interface MathSvg {
  /** SVG markup without width/height/style; sized by the caller. */
  xml: string;
  /** Dimensions in ex, as MathJax reports them. */
  width: number;
  height: number;
  /** Baseline offset in ex (negative: the formula descends below the baseline). */
  verticalAlign: number;
}

/** Smallest size an inline formula shrinks to before it scrolls instead. */
const MIN_SCALE = 0.7;

/** How an inline formula fits its column: whole if it can, then smaller, then
 * at the smallest size in a sideways scroller. */
export function fitMath(
  width: number,
  available: number,
): { scale: number; scroll: boolean } {
  if (width <= available) return { scale: 1, scroll: false };
  const scale = available / width;
  return scale >= MIN_SCALE
    ? { scale, scroll: false }
    : { scale: MIN_SCALE, scroll: true };
}

const PACKAGES = [
  "base",
  "ams",
  "newcommand",
  "boldsymbol",
  "braket",
  "cancel",
  "color",
  "mathtools",
  "noundefined",
  "textmacros",
];

let engine: {
  convert: (tex: string, display: boolean) => string;
} | null = null;

function getEngine() {
  if (engine) return engine;
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const doc = mathjax.document("", {
    InputJax: new TeX({ packages: PACKAGES }),
    OutputJax: new SVG({ fontCache: "none" }),
  });
  engine = {
    convert: (tex, display) =>
      adaptor.innerHTML(doc.convert(tex, { display }) as never),
  };
  return engine;
}

const cache = new Map<string, MathSvg | null>();
const CACHE_LIMIT = 4000;

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
function parseTransform(value: string | undefined): Matrix | null {
  let m = IDENTITY;
  if (!value) return m;
  const re = /(translate|scale|matrix)\(([^)]*)\)/g;
  let rest = value;
  for (const [whole, op, args] of value.matchAll(re)) {
    rest = rest.replace(whole, "");
    const n = args
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (n.some((x) => !Number.isFinite(x))) return null;
    if (op === "translate") m = multiply(m, [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]);
    else if (op === "scale") m = multiply(m, [n[0], 0, 0, n[1] ?? n[0], 0, 0]);
    else if (n.length === 6) m = multiply(m, n as Matrix);
    else return null;
  }
  return rest.trim() ? null : m;
}
// Clip ids must be unique across every SVG on screen.
let clipSequence = 0;

const fmt = (m: Matrix) =>
  `matrix(${m.map((x) => Math.round(x * 1000) / 1000).join(",")})`;

/** react-native-svg misplaces shapes in groups nested under a scaled group
 * (fraction denominators, scripts in radicals). Flatten MathJax's group tree:
 * every shape gets its whole transform as one matrix, directly under <svg>.
 * Returns null for markup it does not recognise; the caller keeps the original. */
export function flattenSvg(svg: string): string | null {
  const open = svg.match(/^<svg[^>]*>/)?.[0];
  if (!open || !svg.endsWith("</svg>")) return null;
  const body = svg.slice(open.length, -"</svg>".length);
  // Each open element: its matrix, and the clip of the nested <svg> it is in.
  const stack: { m: Matrix; clip?: string; svg?: boolean }[] = [
    { m: IDENTITY },
  ];
  const out: string[] = [];
  const clips: string[] = [];
  const tag = /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/g;
  const num = (attrs: string, name: string) =>
    Number(attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? 0);
  let last = 0;
  for (const match of body.matchAll(tag)) {
    const [whole, closing, name, attrs, selfClosing] = match;
    // Only whitespace may sit between tags; text content means <text> etc.
    if (body.slice(last, match.index).trim()) return null;
    last = match.index! + whole.length;
    const top = stack[stack.length - 1];
    if (name === "g" || name === "svg") {
      if (closing) {
        if (!!stack.pop()?.svg !== (name === "svg") || !stack.length)
          return null;
        continue;
      }
      let m: Matrix;
      let clip = top.clip;
      if (name === "svg") {
        // A nested viewport (stretched delimiters): map its viewBox into
        // x/y/width/height, and clip to it as the browser would.
        const box = attrs
          .match(/\sviewBox="([^"]*)"/)?.[1]
          ?.split(/[\s,]+/)
          .map(Number);
        if (!box || box.length !== 4 || box.some((x) => !Number.isFinite(x)))
          return null;
        const [vx, vy, vw, vh] = box;
        const w = num(attrs, "width"),
          h = num(attrs, "height");
        if (!(vw > 0 && vh > 0 && w > 0 && h > 0)) return null;
        m = multiply(
          multiply(top.m, [1, 0, 0, 1, num(attrs, "x"), num(attrs, "y")]),
          [w / vw, 0, 0, h / vh, -vx * (w / vw), -vy * (h / vh)],
        );
        clip = `mjc${clipSequence++}`;
        clips.push(
          `<clipPath id="${clip}"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" transform="${fmt(m)}"/></clipPath>`,
        );
      } else {
        const t = parseTransform(attrs.match(/\stransform="([^"]*)"/)?.[1]);
        if (!t) return null;
        m = multiply(top.m, t);
      }
      if (!selfClosing) stack.push({ m, clip, svg: name === "svg" });
      continue;
    }
    if (name === "path" || name === "rect") {
      if (closing) continue;
      const own = parseTransform(attrs.match(/\stransform="([^"]*)"/)?.[1]);
      if (!own) return null;
      const kept = attrs
        .replace(/\stransform="[^"]*"/, "")
        .replace(/\sdata-[a-z-]+="[^"]*"/g, "");
      const shape = `<${name}${kept} transform="${fmt(multiply(top.m, own))}"/>`;
      // The clip rect carries its own matrix, so wrap the shape in an untransformed group.
      out.push(
        top.clip ? `<g clip-path="url(#${top.clip})">${shape}</g>` : shape,
      );
      continue;
    }
    return null; // <text>, <use>…: leave the original markup
  }
  if (body.slice(last).trim() || stack.length !== 1) return null;
  const defs = clips.length ? `<defs>${clips.join("")}</defs>` : "";
  return `${open}${defs}<g fill="currentColor" stroke="currentColor" stroke-width="0">${out.join("")}</g></svg>`;
}

const attr = (svg: string, name: string) =>
  svg.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** Parse MathJax's root <svg> attributes into numbers. Exported for tests. */
export function parseSvg(svg: string): MathSvg | null {
  const open = svg.match(/^<svg[^>]*>/)?.[0];
  if (!open) return null;
  const width = parseFloat(attr(open, "width") ?? "");
  const height = parseFloat(attr(open, "height") ?? "");
  const align = (attr(open, "style") ?? "").match(
    /vertical-align:\s*(-?[\d.]+)ex/,
  )?.[1];
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  const root = open
    .replace(/\s(width|height|style)="[^"]*"/g, "")
    .replace(/\srole="[^"]*"/, "")
    .replace(/\sfocusable="[^"]*"/, "");
  const xml = root + svg.slice(open.length);
  return {
    xml: flattenSvg(xml) ?? xml,
    width,
    height,
    verticalAlign: align ? parseFloat(align) : 0,
  };
}

/** Render TeX, or null when MathJax rejects it (callers show the source). */
export function renderTex(tex: string, display: boolean): MathSvg | null {
  const key = (display ? "D" : "I") + tex;
  if (cache.has(key)) return cache.get(key)!;
  let result: MathSvg | null = null;
  try {
    // Inline, display-size fractions would stretch every line of their
    // paragraph (a text line cannot grow alone): set them at text size.
    const source = display
      ? tex
      : tex
          .replace(/\\dfrac(?![a-zA-Z])/g, "\\frac")
          .replace(/\\displaystyle(?![a-zA-Z])/g, "");
    const html = getEngine().convert(source, display);
    // MathJax wraps output in <mjx-container>; keep only the <svg>.
    const svg = html.slice(html.indexOf("<svg"));
    // A TeX error renders as an <merror> box (data-mjx-error); show source instead.
    result = /data-mjx-error/.test(svg) ? null : parseSvg(svg);
  } catch {
    result = null;
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
