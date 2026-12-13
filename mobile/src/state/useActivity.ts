import { useMemo } from "react";
import { throttleActivity } from "../lib/activity";
import { useConnection } from "./Connection";

/**
 * Tells the paired computer that the learner touched or typed in this session.
 * It carries no content. A lost note is dropped: it must never disturb studying.
 */
export function useActivity(chatId: string): () => void {
  const { demo, request, status } = useConnection();
  const live = !demo && status === "connected";
  return useMemo(
    () =>
      live
        ? throttleActivity(() => {
            request("POST", "/api/mobile/activity", { chatId }).catch(() => {});
          })
        : () => {},
    [live, request, chatId],
  );
}
