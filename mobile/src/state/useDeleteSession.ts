import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useSyncExternalStore } from "react";
import { Alert } from "react-native";
import { closeDrafts, draftsOf, forgetImages } from "../lib/session-files";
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

const DRAFT_LEFT =
  "It is gone from your computer. This device could not remove an unsent draft of it.";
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
          const own = `${scope}.${id}`;
          closeDrafts(own);
          try {
            const keys = await AsyncStorage.getAllKeys();
            await AsyncStorage.multiRemove(draftsOf(keys, own));
          } catch {
            Alert.alert("Session deleted", DRAFT_LEFT);
          }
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
