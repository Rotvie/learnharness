import { useMemo } from "react";
import { Text, View } from "react-native";
import type { VoiceBoard } from "../lib/voice";
import { readSequence } from "../lib/visual";
import { ui } from "../theme";
import { Prose } from "./Prose";
import { VisualView } from "./Visual";

/** One board: its title, the drawing and the formula that goes with it. */
export function VoiceBoardView({
  boards,
  index,
  animate,
  maxHeight,
  background,
  focus,
}: {
  /** Every board of the call: a drawing may continue the ones before it. */
  boards: VoiceBoard[];
  index: number;
  animate?: boolean;
  maxHeight?: number;
  background?: string;
  /** The figures the tutor is naming. */
  focus?: number[];
}) {
  const board = boards[index];
  const visual = useMemo(
    () => readSequence(boards.slice(0, index + 1).map((item) => item.visual)),
    [boards, index],
  );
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
          focus={focus}
        />
      )}
      {!!board.markdown && <Prose text={board.markdown} />}
    </View>
  );
}
