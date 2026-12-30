import { useMemo, useState } from "react";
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
  room,
  background,
  focus,
  size,
}: {
  /** Every board of the call: a drawing may continue the ones before it. */
  boards: VoiceBoard[];
  index: number;
  animate?: boolean;
  /** Room for the title, the drawing and its formula together. */
  room?: number;
  background?: string;
  /** The figures the tutor is naming. */
  focus?: number[];
  /** Of its text and formulas. */
  size?: number;
}) {
  const board = boards[index];
  const visual = useMemo(
    () => readSequence(boards.slice(0, index + 1).map((item) => item.visual)),
    [boards, index],
  );
  /** Measured, so a tall matrix takes its room from the drawing. */
  const [words, setWords] = useState(board.markdown ? 84 : 0);
  // The same drawing with another formula stays as it is.
  const still = !!board.visual && board.visual === boards[index - 1]?.visual;
  return (
    <View>
      {!!board.title && (
        <Text style={[ui.subtitle, { marginBottom: 10 }]}>{board.title}</Text>
      )}
      {visual && (
        <VisualView
          visual={visual}
          animate={animate && !still}
          maxHeight={
            room && Math.max(180, room - (board.title ? 30 : 0) - words)
          }
          background={background}
          focus={focus}
        />
      )}
      {!!board.markdown && (
        <View onLayout={(event) => setWords(event.nativeEvent.layout.height)}>
          <Prose text={board.markdown} size={size} />
        </View>
      )}
    </View>
  );
}
