import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useSyncExternalStore } from "react";
import { Alert } from "react-native";
import { draftsOf, forgetImages } from "../lib/session-files";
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
export const useDeletedSessions = () =>
  useSyncExternalStore(subscribe, () => deleted);

const WARNING = {
  voice:
    "This permanently removes the conversation and its recap from your computer, and asks ElevenLabs to delete its copy. A session you continued by text stays. This cannot be undone.",
  text: "This permanently removes the session and its messages from your computer, and any unsent draft from this device. What it added to your graph stays. This cannot be undone.",
};

/** Asks once, then deletes a session, written or spoken, for good. */
export function useDeleteSession() {
  const { request, scope } = useConnection();
  return useCallback(
    (
      session: { id: string; title: string; kind: "voice" | "text" },
      onDeleted?: () => void,
    ) => {
      const { id, title, kind } = session;
      const run = async () => {
        try {
          const { remote } = await request<{ remote?: boolean }>(
            "DELETE",
            `/api/mobile/${kind === "voice" ? "voice" : "chats"}/${encodeURIComponent(id)}`,
          );
          deleted = new Set([...deleted, id]);
          listeners.forEach((listener) => listener());
          onDeleted?.();
          if (kind === "voice") {
            if (!remote)
              Alert.alert("Conversation deleted", REMOTE_UNCONFIRMED);
            return;
          }
          forgetImages(id);
          // The session is gone either way: a draft left behind is not an error.
          await AsyncStorage.getAllKeys()
            .then((keys) =>
              AsyncStorage.multiRemove(draftsOf(keys, `${scope}.${id}`)),
            )
            .catch(() => {});
        } catch (error) {
          Alert.alert("Could not delete", deleteFailure(error));
        }
      };
      Alert.alert(`Delete “${title}”?`, WARNING[kind], [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void run() },
      ]);
    },
    [request, scope],
  );
}
