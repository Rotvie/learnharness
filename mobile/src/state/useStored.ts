import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { draftClosed, draftKey } from "../lib/session-files";

/** Unsent work kept on this device, like `useDraft`, for anything that is not
 * plain text. `empty` must be a constant; going back to it removes the copy. */
export function useStored<T>(scope: string, empty: T, persistent = true) {
  const key = draftKey(scope);
  const [state, setState] = useState({ key, value: empty });
  const current = useRef(empty);
  const touched = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let alive = true;
    current.current = empty;
    touched.current = false;
    if (persistent)
      AsyncStorage.getItem(key)
        .then((saved) => {
          // What the learner did while this loaded wins.
          if (!alive || touched.current || saved === null) return;
          current.current = JSON.parse(saved) as T;
          setState({ key, value: current.current });
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key, empty, persistent]);
  const change = useCallback(
    (next: (value: T) => T) => {
      touched.current = true;
      const value = next(current.current);
      current.current = value;
      setState({ key, value });
      if (!persistent) return;
      writes.current = writes.current
        .then(() => {
          const saved = JSON.stringify(value);
          return saved === JSON.stringify(empty) || draftClosed(key)
            ? AsyncStorage.removeItem(key)
            : AsyncStorage.setItem(key, saved);
        })
        .catch(() => {});
    },
    [key, empty, persistent],
  );
  return { value: state.key === key ? state.value : empty, change };
}
