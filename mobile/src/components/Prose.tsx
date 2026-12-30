import Markdown, {
  MarkdownIt,
  type RenderRules,
} from "react-native-markdown-display";
import { memo } from "react";
import { Linking, PixelRatio, Text } from "react-native";
import { mathPlugin } from "../lib/markdown-math";
import { promoteTallMath } from "../lib/tall-math";
import { colors, fonts } from "../theme";
import {
  DisplayMath,
  InlineMath,
  inlineMathHeight,
  inlineMathWidth,
  MathLine,
} from "./Math";
import { CELL_EXTRA, MathCell, MathTable } from "./MathTable";

// Same reading as the desktop transcript: GFM, single newlines as line breaks
// (remark-breaks) and dollar math. Raw HTML stays literal text.
const markdownit = MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
  typographer: false,
}).use(mathPlugin);

const PROSE_SIZE = 17;

// GitHub alerts (`> [!IMPORTANT]`), which the desktop renders as callouts:
// show the kind as a bold label inside the quote instead of the raw marker.
const ALERT =
  /^([ \t]*>[ \t]*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/gim;
const alerts = (text: string) =>
  text.replace(
    ALERT,
    (_, quote: string, kind: string) =>
      `${quote}**${kind[0]}${kind.slice(1).toLowerCase()}**`,
  );
const style = {
  body: {
    color: colors.text,
    fontFamily: fonts.prose,
    fontSize: PROSE_SIZE,
  },
  // Line height sits on the paragraph, not the body: the body's text style is
  // copied onto every text span, where it would override the taller line a
  // paragraph with a big inline formula needs.
  textgroup: { lineHeight: 27 },
  heading1: {
    fontFamily: fonts.title,
    fontSize: 25,
    lineHeight: 31,
    marginTop: 18,
    marginBottom: 8,
  },
  heading2: {
    fontFamily: fonts.title,
    fontSize: 22,
    lineHeight: 28,
    marginTop: 16,
    marginBottom: 6,
  },
  heading3: {
    fontFamily: fonts.title,
    fontSize: 19,
    lineHeight: 25,
    marginTop: 12,
  },
  strong: { fontFamily: fonts.bold, fontWeight: "normal" },
  em: { fontFamily: fonts.italic, fontStyle: "normal" },
  code_inline: {
    fontFamily: fonts.mono,
    fontSize: 14,
    backgroundColor: colors.surface,
    color: colors.text,
  },
  fence: {
    fontFamily: fonts.mono,
    fontSize: 13,
    lineHeight: 21,
    backgroundColor: colors.surface,
    color: colors.text,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
  },
  code_block: {
    fontFamily: fonts.mono,
    fontSize: 13,
    backgroundColor: colors.surface,
    color: colors.text,
  },
  blockquote: {
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  link: { color: colors.accent },
  hr: { backgroundColor: colors.border, height: 1 },
  tr: { borderColor: colors.border },
};
type AstNode = {
  type: string;
  key: string;
  content: string;
  children: AstNode[];
};

/** Height of the tallest inline formula in a text group, in points. */
function tallestMath(
  nodes: AstNode[],
  fontSize: number,
  lineHeight: number,
): number {
  return nodes.reduce(
    (max, node) =>
      Math.max(
        max,
        node.type === "math_inline"
          ? inlineMathHeight(node.content, fontSize, lineHeight)
          : tallestMath(node.children ?? [], fontSize, lineHeight),
      ),
    0,
  );
}

type TextStyles = Record<
  string,
  { fontSize?: number; lineHeight?: number } | undefined
>;

/** Font size and line height of a text group. A heading has its own; they must
 * win over the paragraph's, which would cut off its larger letters. */
function lineOf(
  group: AstNode,
  parents: AstNode[],
  fontSize: number,
  styles: TextStyles,
): { size: number; base: number; lineHeight: number; own: boolean } {
  const heading = parents.find((p) => /^heading\d$/.test(p.type));
  const headingStyle = heading && styles[heading.type];
  const size = headingStyle?.fontSize ?? fontSize;
  const base = headingStyle?.lineHeight ?? styles.textgroup?.lineHeight ?? 0;
  const view = tallestMath(group.children, size, base);
  // A formula view rises by half the extra line height (see InlineMath), so
  // it fits a line of height L when view + (L - base) / 2 <= L.
  // Slack so a top edge is never shaved; the title font sits higher in its line.
  const slack = heading ? 8 : 2;
  const needed = view ? Math.ceil(2 * view - base) + slack : 0;
  return {
    size,
    base,
    lineHeight: Math.max(base, needed),
    own: !!heading || needed > base,
  };
}

/** The line height a span needs when the paragraph's own does not do. */
function lineStyle(
  parents: AstNode[],
  fontSize: number,
  styles: TextStyles,
): { lineHeight: number } | null {
  const group = parents.find((p) => p.type === "textgroup");
  if (!group) return null;
  const line = lineOf(group, parents, fontSize, styles);
  return line.own ? { lineHeight: line.lineHeight } : null;
}

const hasMath = (node: AstNode): boolean =>
  node.type === "math_inline" || (node.children ?? []).some(hasMath);

/** Widest piece of a cell that cannot wrap. Words are estimated: a little
 * wide for Chivo, so they are never split. */
function unbreakableWidth(node: AstNode, fontSize: number): number {
  if (node.type === "math_inline")
    return inlineMathWidth(node.content, fontSize);
  if (node.children?.length)
    return Math.max(
      ...node.children.map((child) => unbreakableWidth(child, fontSize)),
    );
  const longest = Math.max(
    0,
    ...(node.content ?? "").split(/\s+/).map((word) => word.length),
  );
  return longest * fontSize * 0.65 * PixelRatio.getFontScale();
}

/** Per column of a table, the widest content that cannot wrap. */
function unbreakableColumns(table: AstNode, fontSize: number): number[] {
  const widths: number[] = [];
  for (const section of table.children)
    for (const row of section.children)
      row.children.forEach((cell, i) => {
        widths[i] = Math.max(
          widths[i] ?? 0,
          unbreakableWidth(cell, fontSize) + CELL_EXTRA,
        );
      });
  return widths;
}

const cell: RenderRules[string] = (node, children, parents) => (
  <MathCell
    key={node.key}
    id={node.key}
    column={parents[0].children.indexOf(node)}
  >
    {children}
  </MathCell>
);

/** Taller than this, inline math gets its own line (see promoteTallMath). */
const tooTall = (tex: string, fontSize: number) =>
  inlineMathHeight(tex, fontSize) > 2.2 * fontSize;

const ruleCache = new Map<string, RenderRules>();
function rulesFor(fontSize: number, color: string = colors.text): RenderRules {
  const key = `${fontSize}:${color}`;
  let rules = ruleCache.get(key);
  if (!rules) {
    rules = {
      // iOS clips inline views to the line height. A paragraph whose inline
      // math is taller than its lines (scripts, fractions) gets lines tall
      // enough for it; plain prose keeps its rhythm.
      textgroup: (node, children, parents, styles) => {
        const { size } = lineOf(node, parents, fontSize, styles);
        // A text group that is one formula alone (an option label like "$3$")
        // has no text line to sit on: iOS clips it. Lay it out as a block.
        const solid = node.children.filter(
          (child: AstNode) => !(child.type === "text" && !child.content.trim()),
        );
        if (solid.length === 1 && solid[0].type === "math_inline") {
          return (
            <MathLine key={node.key}>
              <InlineMath
                tex={solid[0].content}
                fontSize={size}
                color={color}
                standalone
              />
            </MathLine>
          );
        }
        const line = lineStyle([node, ...parents], fontSize, styles);
        const text = (
          <Text key={node.key} style={[styles.textgroup, line]}>
            {/* iOS takes a paragraph's baseline from its first piece. Starting
                with a formula view throws it off, so lead with text. */}
            {node.children[0]?.type === "math_inline" && (
              <Text style={[styles.body, line]}>{"\u200B"}</Text>
            )}
            {children}
          </Text>
        );
        return hasMath(node) ? (
          <MathLine key={node.key}>{text}</MathLine>
        ) : (
          text
        );
      },
      table: (node, children) => (
        <MathTable
          key={node.key}
          unbreakable={unbreakableColumns(node, fontSize)}
        >
          {children}
        </MathTable>
      ),
      th: cell,
      td: cell,
      // Text spans copy the paragraph's line height; give them the tall one too.
      text: (node, _children, parents, styles, inheritedStyles = {}) => {
        return (
          <Text
            key={node.key}
            style={[
              inheritedStyles,
              styles.text,
              lineStyle(parents, fontSize, styles),
            ]}
          >
            {node.content}
          </Text>
        );
      },
      // Line breaks get the font and line height of the text around them:
      // a bare "\n" in the system font shifts the baseline of the whole paragraph.
      ...Object.fromEntries(
        (["softbreak", "hardbreak"] as const).map((type) => [
          type,
          ((node, _children, parents, styles, inheritedStyles = {}) => {
            return (
              <Text
                key={node.key}
                style={[
                  inheritedStyles,
                  styles.text,
                  lineStyle(parents, fontSize, styles),
                ]}
              >
                {"\n"}
              </Text>
            );
          }) as RenderRules[string],
        ]),
      ),
      math_inline: (node, _children, parents, styles) => {
        const group = parents.find((p: AstNode) => p.type === "textgroup");
        const line = group && lineOf(group, parents, fontSize, styles);
        return (
          <InlineMath
            key={node.key}
            tex={node.content}
            fontSize={line?.size ?? fontSize}
            color={color}
            lineHeight={line?.lineHeight}
          />
        );
      },
      math_block: (node) => (
        <DisplayMath
          key={node.key}
          tex={node.content}
          fontSize={fontSize}
          color={color}
        />
      ),
    };
    ruleCache.set(key, rules);
  }
  return rules;
}
const sizedStyles = new Map([[PROSE_SIZE, style]]);
/** The same prose, larger: a board is read from further away than a chat. */
function styleFor(size: number): typeof style {
  let sized = sizedStyles.get(size);
  if (!sized) {
    sized = {
      ...style,
      body: { ...style.body, fontSize: size },
      textgroup: { lineHeight: Math.round((size * 27) / PROSE_SIZE) },
    };
    sizedStyles.set(size, sized);
  }
  return sized;
}

export const Prose = memo(function Prose({
  text,
  size = PROSE_SIZE,
}: {
  text: string;
  size?: number;
}) {
  return (
    <Markdown
      style={styleFor(size)}
      markdownit={markdownit}
      rules={rulesFor(size)}
      onLinkPress={(url) => {
        if (/^https?:\/\//i.test(url))
          void Linking.openURL(url).catch(() => {});
        return false;
      }}
    >
      {promoteTallMath(alerts(text), (tex) => tooTall(tex, size))}
    </Markdown>
  );
});

const compactStyles = new Map<string, typeof style>();
/** Prose at another size or colour, for option labels, context and answers. */
export const CompactProse = memo(function CompactProse({
  text,
  fontSize,
  color = colors.text,
}: {
  text: string;
  fontSize: number;
  color?: string;
}) {
  const key = `${fontSize}:${color}`;
  let compact = compactStyles.get(key);
  if (!compact) {
    compact = {
      ...style,
      body: {
        ...style.body,
        color,
        fontSize,
      },
      textgroup: { lineHeight: Math.round(fontSize * 1.42) },
      paragraph: { marginTop: 0, marginBottom: 0 },
    } as typeof style;
    compactStyles.set(key, compact);
  }
  return (
    <Markdown
      style={compact}
      markdownit={markdownit}
      rules={rulesFor(fontSize, color)}
    >
      {promoteTallMath(text, (tex) => tooTall(tex, fontSize))}
    </Markdown>
  );
});
