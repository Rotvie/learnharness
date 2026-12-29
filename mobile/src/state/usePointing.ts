import { useEffect, useMemo, useRef, useState } from "react";
import {
  heardUntil,
  letterCount,
  lettersSaid,
  wasCut,
  type Captions,
} from "../lib/captions";
import { mentions, pointedAt } from "../lib/pointing";
import { readSequence } from "../lib/visual";
import type { LiveBoard } from "../lib/voice";

const TICK_MS = 80;
const NONE: number[] = [];

/** The figures of the last board that the tutor is naming right now. Only with
 * the voice's own timing: guessing it would light them up at the wrong word. */
export function usePointing(
  boards: LiveBoard[],
  reply: { text: string; event: number } | undefined,
  captions: Captions,
  /** The tutor has the floor and the last board is in sight. */
  active: boolean,
): number[] {
  const text = reply?.text ?? "";
  const event = reply?.event ?? -1;
  const since = boards.at(-1)?.since;
  const from =
    !since || event < since.event
      ? Infinity
      : event > since.event
        ? 0
        : since.at;
  const visual = useMemo(
    () => readSequence(boards.map((board) => board.visual)),
    [boards],
  );
  const found = useMemo(
    () => (visual && text ? mentions(visual, text, from) : []),
    [visual, text, from],
  );
  /** Figures are numbers: they mean nothing on another board or reply. */
  const place = `${boards.length}:${event}`;
  const [focus, setFocus] = useState({ place, figures: NONE });
  // The reply grows many times a second: the clock reads it, and never restarts.
  const latest = useRef({ place, event, text, found });
  useEffect(() => {
    latest.current = { place, event, text, found };
  }, [place, event, text, found]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const { place, event, text, found } = latest.current;
      const letters = wasCut(captions, event)
        ? null
        : lettersSaid(captions, event, Date.now());
      const figures =
        letters === null
          ? NONE
          : pointedAt(
              found,
              text,
              letters >= letterCount(text)
                ? text.length
                : heardUntil(text, letters),
            );
      setFocus((now) =>
        now.place === place && now.figures.join() === figures.join()
          ? now
          : { place, figures },
      );
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [active, captions]);
  return active && focus.place === place ? focus.figures : NONE;
}
