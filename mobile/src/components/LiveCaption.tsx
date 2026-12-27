import { useEffect, useState } from "react";
import { Text, type TextStyle } from "react-native";
import {
  letterCount,
  lettersSaid,
  PACE,
  phraseAt,
  spokenUntil,
  type Captions,
} from "../lib/captions";
import { colors, ui } from "../theme";

const TICK_MS = 80;

/**
 * The tutor's reply as it is said: one sentence at a time, spoken words lit
 * and the coming ones dim. The last sentence, usually the question, stays.
 */
export function LiveCaption({
  text,
  event,
  captions,
  speaking,
  style,
}: {
  text: string;
  event: number;
  captions: Captions;
  speaking: boolean;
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
  const { said, coming } = phraseAt(text, quiet ? text.length : spoken);
  return (
    <Text accessibilityLabel={text} style={[ui.prose, style]}>
      {said}
      <Text style={{ color: colors.faint }}>{coming}</Text>
    </Text>
  );
}
