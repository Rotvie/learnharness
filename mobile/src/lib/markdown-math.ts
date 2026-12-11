/** markdown-it rules matching the desktop's remark-math reading
 * (singleDollarTextMath): `$…$` and same-line `$$…$$` are inline math; a `$$`
 * fence on its own line opens display math closed by the next `$$`.
 * The desktop's projection has already converted legacy \(…\)/\[…\]. */
import type MarkdownIt from "markdown-it";

type StateInline = Parameters<
  Parameters<MarkdownIt["inline"]["ruler"]["push"]>[1]
>[0];
type StateBlock = Parameters<
  Parameters<MarkdownIt["block"]["ruler"]["push"]>[1]
>[0];

const DOLLAR = 0x24;
const BACKSLASH = 0x5c;

function isEscaped(src: string, pos: number): boolean {
  let n = 0;
  while (pos - 1 - n >= 0 && src.charCodeAt(pos - 1 - n) === BACKSLASH) n++;
  return n % 2 === 1;
}

function inlineMath(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  if (src.charCodeAt(pos) !== DOLLAR) return false;
  const double = src.charCodeAt(pos + 1) === DOLLAR;
  const open = double ? 2 : 1;
  let end = pos + open;
  while (end < posMax) {
    if (src.charCodeAt(end) === DOLLAR && !isEscaped(src, end)) {
      if (!double) {
        // A single-dollar span is closed by exactly one dollar.
        if (src.charCodeAt(end + 1) !== DOLLAR) break;
        end += 2;
        continue;
      }
      if (src.charCodeAt(end + 1) === DOLLAR) break;
    }
    end++;
  }
  if (end >= posMax) return false;
  const content = src.slice(pos + open, end);
  if (!content.trim()) return false;
  if (!silent) {
    const token = state.push("math_inline", "math", 0);
    token.markup = double ? "$$" : "$";
    token.content = content.trim();
  }
  state.pos = end + open;
  return true;
}

function blockMath(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  let max = state.eMarks[startLine];
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  if (pos + 2 > max) return false;
  if (
    state.src.charCodeAt(pos) !== DOLLAR ||
    state.src.charCodeAt(pos + 1) !== DOLLAR
  )
    return false;
  const first = state.src.slice(pos + 2, max);
  // `$$x$$` on one line is inline math in a paragraph (remark-math does the same).
  if (first.includes("$$")) return false;
  if (silent) return true;
  const lines: string[] = [];
  if (first.trim()) lines.push(first);
  let line = startLine;
  let closed = false;
  while (++line < endLine) {
    pos = state.bMarks[line] + state.tShift[line];
    max = state.eMarks[line];
    if (pos < max && state.sCount[line] < state.blkIndent) break;
    const text = state.src.slice(pos, max);
    const close = text.indexOf("$$");
    if (close >= 0) {
      if (text.slice(0, close).trim()) lines.push(text.slice(0, close));
      closed = true;
      break;
    }
    lines.push(state.src.slice(state.bMarks[line], max));
  }
  // An unclosed fence is treated as text, as in the desktop's static render.
  if (!closed) return false;
  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.markup = "$$";
  token.content = lines.join("\n").trim();
  token.map = [startLine, line + 1];
  state.line = line + 1;
  return true;
}

export function mathPlugin(md: MarkdownIt): void {
  md.inline.ruler.after("escape", "math_inline", inlineMath);
  md.block.ruler.before("fence", "math_block", blockMath, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
}
