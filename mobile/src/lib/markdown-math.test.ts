import { test } from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";
import { mathPlugin } from "./markdown-math";
import { parseSvg, renderTex } from "./math";
import { promoteTallMath } from "./tall-math";

const md = MarkdownIt({ breaks: true }).use(mathPlugin);
const inline = (src: string) =>
  md
    .parseInline(src, {})[0]
    .children!.filter((t) => t.type === "math_inline")
    .map((t) => t.content);
const blocks = (src: string) =>
  md
    .parse(src, {})
    .filter((t) => t.type === "math_block")
    .map((t) => t.content);

test("single and same-line double dollars are inline math", () => {
  assert.deepEqual(inline("so $A^T e = 0$ and $$x$$ hold"), ["A^T e = 0", "x"]);
});

test("escaped dollars and code spans are not math", () => {
  assert.deepEqual(inline("costs \\$5 or `$x$`"), []);
});

test("a dollar inside double-dollar math does not close it early", () => {
  assert.deepEqual(inline("$$a \\text{ is } b$$ then $c$"), [
    "a \\text{ is } b",
    "c",
  ]);
});

test("unclosed dollars stay text", () => {
  assert.deepEqual(inline("only $5 here"), []);
});

test("a fenced block is display math, including inside quiz text", () => {
  const src = "A function satisfies\n$$\nf(1+h) = 4 + 3h\n$$\nfor every $h$.";
  assert.deepEqual(blocks(src), ["f(1+h) = 4 + 3h"]);
});

test("a multi-line matrix stays one display block", () => {
  const src = "$$\n\\begin{bmatrix}\n1 & 0 \\\\\n0 & 1\n\\end{bmatrix}\n$$";
  assert.deepEqual(blocks(src), [
    "\\begin{bmatrix}\n1 & 0 \\\\\n0 & 1\n\\end{bmatrix}",
  ]);
});

test("an unclosed fence is left as text", () => {
  assert.deepEqual(blocks("$$\nx + y"), []);
});

test("MathJax renders TeX to a sized SVG and rejects invalid TeX", () => {
  const svg = renderTex("\\hat{x} = (A^TA)^{-1}A^Tb", false);
  assert.ok(svg && svg.width > 0 && svg.height > 0);
  assert.match(svg.xml, /^<svg[^>]*viewBox=/);
  assert.doesNotMatch(svg.xml, /^<svg[^>]*\swidth=/);
  assert.equal(renderTex("\\frac{1}{", false), null);
});

test("parseSvg reads MathJax's ex dimensions and baseline", () => {
  const parsed = parseSvg(
    '<svg style="vertical-align: -0.566ex;" xmlns="http://www.w3.org/2000/svg" width="2.5ex" height="2.262ex" role="img" focusable="false" viewBox="0 -750 1000 1000"><g/></svg>',
  );
  assert.deepEqual(
    parsed && { w: parsed.width, h: parsed.height, v: parsed.verticalAlign },
    { w: 2.5, h: 2.262, v: -0.566 },
  );
});

test("MathJax SVG is flattened: no nested transforms or viewports", () => {
  // Radicals in small fractions and stretched matrix brackets used to render
  // misplaced in react-native-svg.
  for (const tex of [
    "\\tfrac{1}{\\sqrt2}",
    "A = \\begin{bmatrix}1 & 2\\\\ 3 & 4\\\\ 5 & 6\\end{bmatrix}",
  ]) {
    const svg = renderTex(tex, false);
    assert.ok(svg);
    assert.doesNotMatch(svg.xml, /data-mml-node|<svg[^>]*\sx=/);
    assert.match(svg.xml, /transform="matrix\(/);
  }
  assert.match(
    renderTex("\\begin{bmatrix}1\\\\2\\\\3\\end{bmatrix}", false)!.xml,
    /<clipPath id="mjc\d+">/,
  );
});

test("inline display-size fractions are set at text size", () => {
  assert.equal(
    renderTex("\\dfrac{E(h)}{h}", false)!.height,
    renderTex("\\frac{E(h)}{h}", false)!.height,
  );
});

test("inline math too tall for a line becomes a display formula", () => {
  const tall = (tex: string) => tex.includes("bmatrix");
  assert.equal(
    promoteTallMath(
      "$Q = \\begin{bmatrix}1\\\\2\\end{bmatrix}$. Its columns are $q_1$ and $q_2$.",
      tall,
    ),
    "$$\nQ = \\begin{bmatrix}1\\\\2\\end{bmatrix}.\n$$\n\nIts columns are $q_1$ and $q_2$.",
  );
  assert.equal(
    promoteTallMath(
      "Then $$M = \\begin{bmatrix}a\\end{bmatrix}$$\nso done.",
      tall,
    ),
    "Then\n\n$$\nM = \\begin{bmatrix}a\\end{bmatrix}\n$$\nso done.",
  );
  // Lists, quotes, code and short formulas are left alone.
  for (const keep of [
    "- item $\\begin{bmatrix}1\\end{bmatrix}$",
    "> $\\begin{bmatrix}1\\end{bmatrix}$",
    "`$\\begin{bmatrix}1\\end{bmatrix}$`",
    "plain $x^2$ text",
  ])
    assert.equal(promoteTallMath(keep, tall), keep);
});
