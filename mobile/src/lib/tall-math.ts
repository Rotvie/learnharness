/**
 * Inline formulas too tall for a line of text (matrices, stacked fractions)
 * become display formulas on their own lines. iOS gives every line of a
 * paragraph the same height, so one tall inline formula would spread out the
 * whole paragraph or overlap its neighbours.
 *
 * Works line by line and leaves alone what it cannot split safely: code,
 * $$ blocks, list items, quotes and tables keep their inline math.
 */
const INLINE_MATH =
  /(?<!\\)\$\$([^\n]+?)(?<!\\)\$\$|(?<![\\$])\$(?!\$)([^$\n]+?)(?<!\\)\$(?!\$)/g;
const KEEP_LINE = /^\s*(?:>|[-*+]\s|\d+[.)]\s|\|)/;
const FENCE = /^\s*(```|~~~)/;

export function promoteTallMath(
  text: string,
  isTall: (tex: string) => boolean,
): string {
  if (!text.includes("$")) return text;
  let fence: string | null = null;
  let mathBlock = false;
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const opener = line.match(FENCE)?.[1];
    if (fence) {
      if (opener === fence) fence = null;
      out.push(line);
      continue;
    }
    if (opener) {
      fence = opener;
      out.push(line);
      continue;
    }
    if (line.trim() === "$$") mathBlock = !mathBlock;
    if (mathBlock || line.trim() === "$$" || KEEP_LINE.test(line)) {
      out.push(line);
      continue;
    }
    // Code spans keep their dollars: blank them out while searching.
    const masked = line.replace(/`+[^`]*`+/g, (code) =>
      " ".repeat(code.length),
    );
    let rest = 0;
    let carry = "";
    for (const match of masked.matchAll(INLINE_MATH)) {
      const tex = (match[1] ?? match[2]).trim();
      if (!isTall(tex)) continue;
      const start = match.index!;
      const before = carry + line.slice(rest, start);
      if (before.trim()) out.push(before.trimEnd(), "");
      rest = start + match[0].length;
      // Punctuation right after the formula ends it, as in a display formula.
      const punct = line.slice(rest).match(/^[.,;:]/)?.[0] ?? "";
      rest += punct.length;
      out.push("$$", tex + punct, "$$", "");
      carry = "";
    }
    const after = line.slice(rest);
    if (rest === 0) out.push(line);
    else if (after.trim()) out.push(after.trimStart());
    else if (out[out.length - 1] === "") out.pop();
  }
  return out.join("\n");
}
