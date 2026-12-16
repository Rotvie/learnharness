import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { fitMath, renderTex } from "../lib/math";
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

/** Width inline formulas must fit in: null until measured, Infinity inside a
 * table, where columns take the width of their formulas. */
export const MathWidth = createContext<number | null>(null);

/** What tapping the surrounding control does. iOS never scrolls a ScrollView
 * inside the view holding the touch, so in a pressable option a scrolling
 * formula must take the tap itself, from inside its scroller. */
export const MathPress = createContext<(() => void) | undefined>(undefined);

/** Measures the column a line of text with formulas is in. */
export function MathLine({ children }: { children: ReactNode }) {
  const outer = useContext(MathWidth);
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState<number | null>(null);
  // Before the first paint; onLayout then follows rotation and resizing.
  useLayoutEffect(() => {
    ref.current?.measure((_x, _y, measured) => setWidth(measured || null));
  }, []);
  if (outer === Infinity) return children;
  return (
    <View
      ref={ref}
      style={{ width: "100%" }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width || null)}
    >
      <MathWidth.Provider value={width}>{children}</MathWidth.Provider>
    </View>
  );
}

function Source({ tex, display }: { tex: string; display: boolean }) {
  return (
    <Text style={{ fontFamily: fonts.mono, fontSize: 14, color: colors.muted }}>
      {display ? `$$${tex}$$` : `$${tex}$`}
    </Text>
  );
}

const liftOf = (svg: { verticalAlign: number }, fontSize: number, scale = 1) =>
  Math.max(
    0,
    DESCENT_PER_FONT_SIZE * fontSize +
      svg.verticalAlign * fontSize * scale * EX_PER_FONT_SIZE,
  );

/** Width of an inline formula at a font size, before any fitting. */
export function inlineMathWidth(tex: string, fontSize: number): number {
  const svg = renderTex(tex, false);
  // Invalid TeX shows as its monospaced source, which wraps.
  return svg ? svg.width * fontSize * EX_PER_FONT_SIZE : 0;
}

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
  const column = useContext(MathWidth);
  const onPress = useContext(MathPress);
  const svg = renderTex(tex, false);
  if (!svg) return <Source tex={tex} display={false} />;
  // A point of slack, so rounding never pushes the view off its line.
  const available = column === null ? Infinity : column - 1;
  const { scale, scroll } = fitMath(
    svg.width * fontSize * EX_PER_FONT_SIZE,
    available,
  );
  const ex = fontSize * scale * EX_PER_FONT_SIZE;
  const formula = (
    <SvgXml
      xml={svg.xml}
      width={svg.width * ex}
      height={svg.height * ex}
      color={color}
      // Layout rounds the height to whole pixels, which would scale a long
      // formula down and centre it, indenting it by a few points.
      preserveAspectRatio="xMinYMid meet"
    />
  );
  return (
    // An inline view sits on the text baseline; MathJax's vertical-align says
    // how far the formula descends below it. Android puts the view's bottom on
    // that baseline and lets it draw below, so there it is moved down instead.
    <View
      accessible
      accessibilityLabel={tex}
      style={{
        alignSelf: standalone ? "flex-start" : undefined,
        ...(standalone
          ? null
          : Platform.OS === "android"
            ? { transform: [{ translateY: -svg.verticalAlign * ex }] }
            : { paddingBottom: liftOf(svg, fontSize, scale) + extraLift }),
      }}
    >
      {scroll ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always" // Leave taps to the option around it.
          showsHorizontalScrollIndicator={false}
          style={{ width: available, height: svg.height * ex, flexGrow: 0 }}
        >
          {onPress ? (
            <Pressable accessible={false} onPress={onPress}>
              {formula}
            </Pressable>
          ) : (
            formula
          )}
        </ScrollView>
      ) : (
        formula
      )}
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
      keyboardShouldPersistTaps="always" // Leave taps to the option around it.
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
