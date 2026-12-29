import { useCallback, useSyncExternalStore } from "react";
import { Alert } from "react-native";
import { deleteFailure, REMOTE_UNCONFIRMED } from "../lib/voice";
import { useConnection } from "./Connection";

/** Deleted from this phone since it opened. Lists hide them at once, before
 * the next read; ids are never used again. */
let deleted: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useDeletedVoice = () =>
  useSyncExternalStore(subscribe, () => deleted);

/** Asks once, then deletes a conversation for good. */
export function useDeleteVoice() {
  const { request } = useConnection();
  return useCallback(
    (talk: { id: string; title: string }, onDeleted?: () => void) => {
      const run = async () => {
        try {
          const { remote } = await request<{ remote: boolean }>(
            "DELETE",
            `/api/mobile/voice/${encodeURIComponent(talk.id)}`,
          );
          deleted = new Set([...deleted, talk.id]);
          listeners.forEach((listener) => listener());
          onDeleted?.();
          if (!remote) Alert.alert("Conversation deleted", REMOTE_UNCONFIRMED);
        } catch (error) {
          Alert.alert("Could not delete", deleteFailure(error));
        }
      };
      Alert.alert(
        `Delete “${talk.title}”?`,
        "This permanently removes the conversation and its recap from your computer, and asks ElevenLabs to delete its copy. A session you continued by text stays. This cannot be undone.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: () => void run() },
        ],
      );
    },
    [request],
  );
}
