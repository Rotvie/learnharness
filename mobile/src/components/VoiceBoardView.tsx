import { useMemo } from "react";
import { Text, View } from "react-native";
import type { VoiceBoard } from "../lib/voice";
import { readVisual } from "../lib/visual";
import { ui } from "../theme";
import { Prose } from "./Prose";
import { VisualView } from "./Visual";

/** One board: its title, the drawing and the formula that goes with it. */
export function VoiceBoardView({
  board,
  animate,
  maxHeight,
  background,
}: {
  board: VoiceBoard;
  animate?: boolean;
  maxHeight?: number;
  background?: string;
}) {
  const visual = useMemo(() => readVisual(board.visual), [board.visual]);
  return (
    <View>
      {!!board.title && (
        <Text style={[ui.subtitle, { marginBottom: 10 }]}>{board.title}</Text>
      )}
      {visual && (
        <VisualView
          visual={visual}
          animate={animate}
          maxHeight={maxHeight}
          background={background}
        />
      )}
      {!!board.markdown && <Prose text={board.markdown} />}
    </View>
  );
}
