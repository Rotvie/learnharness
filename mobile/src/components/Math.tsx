import { memo } from "react";
import { ScrollView, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { renderTex } from "../lib/math";
import { colors, fonts } from "../theme";

/** MathJax reports sizes in ex. Its ex is half an em; scaling by 1.06 matches
 * the x-height of Source Sans 3, as MathJax's own matchFontHeight would. */
const EX_PER_FONT_SIZE = 0.5 * 1.06;
/** iOS sets an inline view's bottom on the line's descender, not on the text
 * baseline, and clips anything moved below its line. So the formula is lifted
 * with bottom padding, never translated down: its baseline lands on the text
 * baseline unless it is deeper than the font's descent (fractions), in which
 * case it rides slightly high instead of being cut off. */
const DESCENT_PER_FONT_SIZE = 0.26;

function Source({ tex, display }: { tex: string; display: boolean }) {
  return (
    <Text style={{ fontFamily: fonts.mono, fontSize: 14, color: colors.muted }}>
      {display ? `$$${tex}$$` : `$${tex}$`}
    </Text>
  );
}

const liftOf = (svg: { verticalAlign: number }, fontSize: number) =>
  Math.max(
    0,
    DESCENT_PER_FONT_SIZE * fontSize +
      svg.verticalAlign * fontSize * EX_PER_FONT_SIZE,
  );

/** Height of an inline formula's view at a font size, lift included, for
 * line-height decisions. */
export function inlineMathHeight(tex: string, fontSize: number): number {
  const svg = renderTex(tex, false);
  return svg
    ? svg.height * fontSize * EX_PER_FONT_SIZE + liftOf(svg, fontSize)
    : 0;
}

export const InlineMath = memo(function InlineMath({
  tex,
  fontSize,
  color = colors.text,
  standalone = false,
  extraLift = 0,
}: {
  tex: string;
  fontSize: number;
  color?: string;
  /** Laid out as a block (a label that is only a formula), not inside text. */
  standalone?: boolean;
  /** Raised line height: iOS centres the text in it but keeps the view at
   * the bottom, so the view rises by half the extra. */
  extraLift?: number;
}) {
  const svg = renderTex(tex, false);
  if (!svg) return <Source tex={tex} display={false} />;
  const ex = fontSize * EX_PER_FONT_SIZE;
  return (
    // An inline view sits on the text baseline; MathJax's vertical-align says
    // how far the formula descends below it.
    <View
      accessible
      accessibilityLabel={tex}
      style={{
        alignSelf: standalone ? "flex-start" : undefined,
        paddingBottom: standalone ? 0 : liftOf(svg, fontSize) + extraLift,
      }}
    >
      <SvgXml
        xml={svg.xml}
        width={svg.width * ex}
        height={svg.height * ex}
        color={color}
      />
    </View>
  );
});

export const DisplayMath = memo(function DisplayMath({
  tex,
  fontSize,
  color = colors.text,
}: {
  tex: string;
  fontSize: number;
  color?: string;
}) {
  const svg = renderTex(tex, true);
  if (!svg) return <Source tex={tex} display />;
  const ex = fontSize * EX_PER_FONT_SIZE;
  const width = svg.width * ex;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginVertical: 10 }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
    >
      <View accessible accessibilityLabel={tex} style={{ paddingVertical: 4 }}>
        <SvgXml
          xml={svg.xml}
          width={width}
          height={svg.height * ex}
          color={color}
        />
      </View>
    </ScrollView>
  );
});
