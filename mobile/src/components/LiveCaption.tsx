import { useEffect, useState } from "react";
import { Text, View, type TextStyle } from "react-native";
import {
  letterCount,
  lettersSaid,
  PACE,
  phraseAt,
  spokenUntil,
  wasCut,
  type Captions,
} from "../lib/captions";
import { colors, ui } from "../theme";

const TICK_MS = 80;

/**
 * The tutor's reply as it is said: one sentence at a time, spoken words lit
 * and the coming ones dim. The question that closes it stays, whole, with the
 * sentence it rests on above it.
 */
export function LiveCaption({
  text,
  event,
  captions,
  speaking,
  premise: room,
  style,
}: {
  text: string;
  event: number;
  captions: Captions;
  speaking: boolean;
  /** Whether there is room for the sentence before the question. */
  premise: boolean;
  style?: TextStyle;
}) {
  const [spoken, setSpoken] = useState(0);
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    const from = Date.now();
    const total = letterCount(text);
    const timer = setInterval(() => {
      const now = Date.now();
      const letters =
        lettersSaid(captions, event, now) ??
        Math.floor(((now - from) / 1000) * PACE);
      setSpoken(letters >= total ? text.length : spokenUntil(text, letters));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [text, event, captions]);
  // The voice stopped and stayed quiet: nothing is left to say.
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(!speaking), speaking ? 0 : 2500);
    return () => clearTimeout(timer);
  }, [speaking, text]);
  const cut = wasCut(captions, event);
  const { said, coming, premise } = phraseAt(
    text,
    // What the learner spoke over was never heard, however long it is quiet.
    quiet && !cut ? text.length : spoken,
  );
  return (
    <View accessible accessibilityLabel={cut ? said : text} style={{ gap: 6 }}>
      {room && !!premise && (
        // Its end is what the question leans on.
        <Text numberOfLines={2} ellipsizeMode="head" style={ui.subtitle}>
          {premise}
        </Text>
      )}
      <Text style={[ui.prose, style]}>
        {said}
        <Text style={{ color: colors.faint }}>{coming}</Text>
      </Text>
    </View>
  );
}
