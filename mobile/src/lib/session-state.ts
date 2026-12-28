import type { ChatKind, SessionSummary } from "./contracts";
import type { VoiceSummary } from "./voice";

/** A spoken conversation as a row of the one session list, as on the desktop. */
export interface VoiceEntry {
  kind: "voice";
  id: string;
  title: string;
  updatedAt: string;
  status: VoiceSummary["status"];
  seconds: number;
}
export type SessionEntry = SessionSummary | VoiceEntry;
export type SessionFilter = ChatKind | "voice" | "all";

export const voiceEntry = ({
  id,
  topic,
  startedAt,
  status,
  seconds,
}: VoiceSummary): VoiceEntry => ({
  kind: "voice",
  id,
  title: topic,
  updatedAt: startedAt,
  status,
  seconds,
});

export function filterSessions<T extends SessionEntry>(
  sessions: T[],
  filter: SessionFilter,
  query: string,
): T[] {
  const needle = query.trim().toLocaleLowerCase();
  return sessions
    .filter(
      (session) =>
        (filter === "all" || session.kind === filter) &&
        (!needle || session.title.toLocaleLowerCase().includes(needle)),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
const waits = (session: SessionSummary) =>
  !session.busy && !!(session.pendingQuestion || session.pendingProblem);

/** The session Continue reopens, chosen as the desktop's Home does: the latest
 * one whose question or problem waits for the learner. */
export function continueTarget(
  sessions: SessionSummary[],
): SessionSummary | null {
  return filterSessions(sessions.filter(waits), "all", "")[0] ?? null;
}

const KINDS = { teach: "Teaching", practice: "Practice", voice: "Voice" };
export function dayLabel(date: Date, now = new Date()): string {
  const day = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(now) - day(date)) / 86_400_000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}
/** The quiet line under a title. `waiting` puts it in the accent colour. */
export function entryMeta(
  entry: SessionEntry,
  now = new Date(),
): { text: string; waiting: boolean } {
  const day = dayLabel(new Date(entry.updatedAt), now);
  if (entry.kind === "voice") {
    const state =
      entry.status === "active"
        ? "In progress"
        : entry.status === "processing"
          ? "Preparing recap"
          : entry.status === "lost"
            ? "Not available"
            : entry.seconds < 60
              ? `${Math.round(entry.seconds)} s`
              : `${Math.round(entry.seconds / 60)} min`;
    return { text: `${KINDS.voice} · ${state} · ${day}`, waiting: false };
  }
  if (entry.busy) return { text: `Working · ${day}`, waiting: false };
  if (waits(entry))
    return { text: `Waiting for your answer · ${day}`, waiting: true };
  return { text: `${KINDS[entry.kind]} · ${day}`, waiting: false };
}
export function toggleValue(
  values: string[],
  value: string,
  multi: boolean,
): string[] {
  // As on the desktop, tapping a single choice again keeps it.
  if (!multi) return [value];
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}
/** Only clear the exact version sent; text added during a request remains. */
export function draftAfterSend(current: string, sent: string): string {
  return current === sent ? "" : current;
}
export function appendDictation(prefix: string, transcript: string): string {
  return [prefix.trimEnd(), transcript.trim()].filter(Boolean).join(" ");
}
