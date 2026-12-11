import Markdown, {
  MarkdownIt,
  type RenderRules,
} from "react-native-markdown-display";
import { memo } from "react";
import { Linking, Text } from "react-native";
import { mathPlugin } from "../lib/markdown-math";
import { promoteTallMath } from "../lib/tall-math";
import { colors, fonts } from "../theme";
import { DisplayMath, InlineMath, inlineMathHeight } from "./Math";

// Same reading as the desktop transcript: GFM, single newlines as line breaks
// (remark-breaks) and dollar math. Raw HTML stays literal text.
const markdownit = MarkdownIt({
  html: false,
  linkify: false,
  breaks: true,
  typographer: false,
}).use(mathPlugin);

const PROSE_SIZE = 19;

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
  textgroup: { lineHeight: 28 },
  heading1: {
    fontFamily: fonts.title,
    fontSize: 31,
    lineHeight: 36,
    marginTop: 18,
    marginBottom: 8,
  },
  heading2: {
    fontFamily: fonts.title,
    fontSize: 27,
    lineHeight: 32,
    marginTop: 16,
    marginBottom: 6,
  },
  heading3: {
    fontFamily: fonts.title,
    fontSize: 23,
    lineHeight: 28,
    marginTop: 12,
  },
  strong: { fontFamily: fonts.bold },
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
  table: { borderColor: colors.border },
  tr: { borderColor: colors.border },
};
type AstNode = {
  type: string;
  key: string;
  content: string;
  children: AstNode[];
};

/** Height of the tallest inline formula in a text group, in points. */
function tallestMath(nodes: AstNode[], fontSize: number): number {
  return nodes.reduce(
    (max, node) =>
      Math.max(
        max,
        node.type === "math_inline"
          ? inlineMathHeight(node.content, fontSize)
          : tallestMath(node.children ?? [], fontSize),
      ),
    0,
  );
}

/** A line height that fits the group's tallest inline formula, or null when
 * the paragraph's own line height already does. */
function tallLine(
  group: AstNode,
  fontSize: number,
  styles: Record<string, unknown>,
): { lineHeight: number } | null {
  const view = tallestMath(group.children, fontSize);
  if (!view) return null;
  // A formula view rises by half the extra line height (see InlineMath), so
  // it fits a line of height L when view + (L - base) / 2 <= L.
  const base =
    (styles.textgroup as { lineHeight?: number } | undefined)?.lineHeight ?? 0;
  const needed = Math.ceil(2 * view - base) + 2; // 2 pt so a top edge is never shaved
  return needed > base ? { lineHeight: needed } : null;
}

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
      textgroup: (node, children, _parent, styles) => {
        // A text group that is one formula alone (an option label like "$3$")
        // has no text line to sit on: iOS clips it. Lay it out as a block.
        const solid = node.children.filter(
          (child: AstNode) => !(child.type === "text" && !child.content.trim()),
        );
        if (solid.length === 1 && solid[0].type === "math_inline") {
          return (
            <InlineMath
              key={node.key}
              tex={solid[0].content}
              fontSize={fontSize}
              color={color}
              standalone
            />
          );
        }
        const line = tallLine(node, fontSize, styles);
        return (
          <Text key={node.key} style={[styles.textgroup, line]}>
            {/* iOS takes a paragraph's baseline from its first piece. Starting
                with a formula view throws it off, so lead with text. */}
            {node.children[0]?.type === "math_inline" && (
              <Text style={[styles.body, line]}>{"\u200B"}</Text>
            )}
            {children}
          </Text>
        );
      },
      // Text spans copy the paragraph's line height; give them the tall one too.
      text: (node, _children, parents, styles, inheritedStyles = {}) => {
        const group = parents.find((p: AstNode) => p.type === "textgroup");
        return (
          <Text
            key={node.key}
            style={[
              inheritedStyles,
              styles.text,
              group && tallLine(group, fontSize, styles),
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
            const group = parents.find((p: AstNode) => p.type === "textgroup");
            return (
              <Text
                key={node.key}
                style={[
                  inheritedStyles,
                  styles.text,
                  group && tallLine(group, fontSize, styles),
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
        const tall = group && tallLine(group, fontSize, styles);
        const base =
          (styles.textgroup as { lineHeight?: number } | undefined)
            ?.lineHeight ?? 0;
        return (
          <InlineMath
            key={node.key}
            tex={node.content}
            fontSize={fontSize}
            color={color}
            extraLift={tall ? (tall.lineHeight - base) / 2 : 0}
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
const rules = rulesFor(PROSE_SIZE);

export const Prose = memo(function Prose({ text }: { text: string }) {
  return (
    <Markdown
      style={style}
      markdownit={markdownit}
      rules={rules}
      onLinkPress={(url) => {
        if (/^https?:\/\//i.test(url))
          void Linking.openURL(url).catch(() => {});
        return false;
      }}
    >
      {promoteTallMath(alerts(text), (tex) => tooTall(tex, PROSE_SIZE))}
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
      textgroup: { lineHeight: Math.round(fontSize * 1.35) },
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
