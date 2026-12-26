/** The live call as the phone sees it. The saved record, read back from
 * ElevenLabs by the computer, replaces it once the call ends. */
export interface VoiceTurn {
  role: "tutor" | "learner";
  text: string;
}
export interface VoiceBoard {
  title: string;
  markdown: string;
}
export interface VoiceSummary {
  id: string;
  topic: string;
  startedAt: string;
  status: VoiceStatus;
  seconds: number;
}
export type VoiceStatus = "active" | "processing" | "done" | "lost";
export interface VoiceList {
  available: boolean;
  sessions: VoiceSummary[];
}
export interface VoiceSession extends VoiceSummary {
  chatId: string | null;
  turns: VoiceTurn[];
  boards: VoiceBoard[];
  understood: string[];
  unclear: string[];
  busy: boolean;
}
export interface VoiceStart {
  id: string;
  topic: string;
  token: string;
  variables: Record<string, string>;
}

/** Expression marks such as [warm] steer the voice and are not words. */
export const spokenText = (text: string) =>
  text.replace(/\[[a-zA-Z][a-zA-Z ,'-]{0,30}\]\s*/g, "").trim();

type LiveTurn = VoiceTurn & { event: number };
export interface LiveCall {
  turns: LiveTurn[];
  boards: VoiceBoard[];
}
export const emptyCall: LiveCall = { turns: [], boards: [] };
export type LiveEvent =
  | { type: "message"; role: VoiceTurn["role"]; text: string; event: number }
  /** The learner interrupted: only this much of the reply was heard. */
  | { type: "correction"; text: string; event: number }
  | { type: "board"; board: VoiceBoard };

export function liveCall(state: LiveCall, action: LiveEvent): LiveCall {
  if (action.type === "board") {
    const markdown = action.board.markdown.trim().slice(0, 4000);
    if (!markdown) return state;
    return {
      ...state,
      boards: [
        ...state.boards,
        { title: action.board.title.trim().slice(0, 120), markdown },
      ],
    };
  }
  const text = spokenText(action.text);
  if (action.type === "correction") {
    return {
      ...state,
      turns: state.turns
        .map((turn) =>
          turn.role === "tutor" && turn.event === action.event
            ? { ...turn, text }
            : turn,
        )
        .filter((turn) => turn.text),
    };
  }
  // A silent turn arrives as "...".
  if (!/[\p{L}\p{N}]/u.test(text)) return state;
  const next = { role: action.role, text, event: action.event };
  // The same reply can be sent again: replace it instead of repeating it.
  const last = state.turns.at(-1);
  if (last?.role === next.role && last.event === next.event)
    return { ...state, turns: [...state.turns.slice(0, -1), next] };
  return { ...state, turns: [...state.turns, next] };
}

/**
 * Signals to the tutor are optional, but the SDK throws when the call is
 * already over, and an error nobody catches closes the whole app. Returns
 * whether the signal was sent.
 */
export function whileCalling(send: () => void): boolean {
  try {
    send();
    return true;
  } catch {
    return false;
  }
}

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What the learner sends to the study session, only when they ask to. */
export const followUp = (topic: string, unclear: string[]) =>
  `Conversé por voz sobre «${topic}» y esto me quedó pendiente:\n${unclear
    .map((item) => `- ${item}`)
    .join("\n")}\n\nAyúdame a resolverlo, empezando por lo más básico.`;
