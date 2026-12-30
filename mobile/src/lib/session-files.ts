import type { PendingQuestion } from "./contracts";

/** What this phone keeps of a written session: unsent work, in storage, and the
 * last images shown, in memory. */
const DRAFTS = "learnharness.draft.";
export const draftKey = (scope: string) => `${DRAFTS}${scope}`;
/** `scope` is a computer and a session; an open question adds to it. */
export function draftsOf(keys: readonly string[], scope: string): string[] {
  const own = draftKey(scope);
  return keys.filter((key) => key === own || key.startsWith(`${own}.`));
}
/** Drafts of one question share this scope. */
export const questionScope = (scope: string, question: PendingQuestion) =>
  `${scope}.question.${question.toolCallId}.${question.occurrence?.messageId ?? ""}`;
/** Drafts of questions that no longer wait: answered on the computer, or skipped. */
export function staleAnswers(
  keys: readonly string[],
  scope: string,
  waiting: PendingQuestion | null,
): string[] {
  const kept = waiting ? draftsOf(keys, questionScope(scope, waiting)) : [];
  return keys.filter(
    (key) =>
      key.startsWith(`${draftKey(scope)}.question.`) && !kept.includes(key),
  );
}
/** Sessions deleted since the app opened, as `scope`. */
const closed = new Set<string>();
/** Called before the drafts are removed: a write still waiting its turn would
 * put one back. */
export const closeDrafts = (scope: string) => void closed.add(scope);
export const draftClosed = (key: string): boolean =>
  [...closed].some((scope) => draftsOf([key], scope).length > 0);

const IMAGES = 12;
/** Recently shown images, so scrolling a virtualized list does not refetch. */
const images = new Map<string, { chatId: string; uri: string }>();
const forgotten = new Set<string>();
const imageAt = (chatId: string, key: string) => `${chatId}/${key}`;
export const shownImage = (chatId: string, key: string): string | null =>
  images.get(imageAt(chatId, key))?.uri ?? null;
export function rememberImage(chatId: string, key: string, uri: string) {
  // One that was still loading when its session was deleted.
  if (forgotten.has(chatId)) return;
  images.set(imageAt(chatId, key), { chatId, uri });
  if (images.size > IMAGES) images.delete(images.keys().next().value!);
}
export function forgetImages(chatId: string) {
  forgotten.add(chatId);
  for (const [at, image] of images)
    if (image.chatId === chatId) images.delete(at);
}
