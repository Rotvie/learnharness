/** At most one activity note per minute, however much the learner touches the screen. */
export const ACTIVITY_INTERVAL = 60_000;

/** Wraps `report` so that a burst of touches sends one note. */
export function throttleActivity(
  report: () => void,
  now: () => number = Date.now,
): () => void {
  let last = -Infinity;
  return () => {
    const at = now();
    // A clock moved backwards must not silence the log.
    if (at >= last && at - last < ACTIVITY_INTERVAL) return;
    last = at;
    report();
  };
}
