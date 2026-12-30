/** The live call as the phone sees it. The saved record, read back from
 * ElevenLabs by the computer, replaces it once the call ends. */
import { letterCount, voiceReached, type Captions } from "./captions";
import { RpcError } from "./transport";
import { readVisual } from "./visual";

/** The language the tutor speaks, by its own name. */
export const LANGUAGES = [
  { id: "es", name: "Español" },
  { id: "en", name: "English" },
] as const;
export type VoiceLanguage = (typeof LANGUAGES)[number]["id"];
/** Anything unknown, or nothing chosen yet, is Spanish. */
export const readLanguage = (value: unknown): VoiceLanguage =>
  LANGUAGES.find(({ id }) => id === value)?.id ?? "es";

export interface VoiceTurn {
  role: "tutor" | "learner";
  text: string;
}
export interface VoiceBoard {
  title: string;
  markdown: string;
  /** A drawing as the tutor asked for it; `readVisual` makes sense of it. */
  visual?: unknown;
}
/** What a tool asks for. A formula joins the drawing already there only if the
 * tutor says so: beside another example it would mislead. */
export type VoiceBoardRequest = VoiceBoard & {
  joins?: boolean;
  /** The prepared scene it shows. */
  scene?: string;
};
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
  /** Missing in conversations from before the choice, all in Spanish. */
  language?: VoiceLanguage;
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
  /** The boards prepared for this call; `readScenes` makes sense of them. */
  scenes?: unknown;
}
/** The lesson is still being prepared: the same request again gets it. */
export interface VoicePreparing {
  preparing: true;
}

/** Expression marks such as [warm] steer the voice and are not words. Two pieces
 * of one reply can arrive with no space between them. */
export const spokenText = (text: string) =>
  text
    .replace(/\[[a-zA-Z][a-zA-Z ,'-]{0,30}\]\s*/g, "")
    .replace(/(\p{Ll}[.!?…])(?=[\p{Lu}¿¡])/gu, "$1 ")
    .trim();

export const DRAWINGS = ["draw_plane", "draw_bars", "draw_flow"] as const;
/** What a tool call puts on the board. */
export function boardOf(
  tool: string,
  input: Record<string, unknown>,
): VoiceBoardRequest {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  if (tool === "show_on_screen")
    return {
      title: text(input.title),
      markdown: text(input.markdown),
      joins: input.with_drawing === true,
    };
  const { title, latex, ...rest } = input;
  const tex = text(latex)
    .trim()
    .replace(/^\$+|\$+$/g, "")
    .trim();
  return {
    title: text(title),
    markdown: tex ? `$$\n${tex}\n$$` : "",
    visual: { tool, ...rest },
  };
}

type LiveTurn = VoiceTurn & {
  event: number;
  /** The reply as received, marks included, while it is still arriving. */
  raw?: string;
  /** Only what was heard of it before the learner interrupted. */
  corrected?: true;
};
/** A board of the call going on, and how far the reply had come when it
 * appeared: the words before it were about something else. */
export type LiveBoard = VoiceBoard & {
  since: {
    event: number;
    at: number;
    letters: number;
    asked: number;
    /** Letters of the tutor in the whole call by then, and learner turns. */
    said?: number;
    answers?: number;
  };
  scene?: string;
  /** How many times the learner had spoken when it came on screen. */
  answers?: number;
  /** When it came on screen. */
  shown?: number;
};
export interface LiveCall {
  turns: LiveTurn[];
  /** On screen now or before. */
  boards: LiveBoard[];
  /** Asked for already, for words the voice has not got to. */
  coming: LiveBoard[];
  /** The last reply the learner spoke over: what it still asks for comes too
   * late, however late that is. */
  cut: number | null;
  /** The tutor said nothing since then. */
  hushed: boolean;
  /** Replies of which nothing was heard: their text can still arrive. */
  unheard: number[];
}
export const emptyCall: LiveCall = {
  turns: [],
  boards: [],
  coming: [],
  cut: null,
  hushed: false,
  unheard: [],
};
export const timesSpoken = ({ turns }: LiveCall) =>
  turns.filter(({ role }) => role === "learner").length;
/** Everything the tutor has written so far, in letters. */
export const lettersWritten = ({ turns }: LiveCall) =>
  turns.reduce(
    (sum, { role, text }) => sum + (role === "tutor" ? letterCount(text) : 0),
    0,
  );
const lastReply = ({ turns }: LiveCall) =>
  turns.findLast(({ role }) => role === "tutor");
/** The boards the learner saw, for the recap: some were asked for and dropped. */
export const seenBoards = ({ boards }: LiveCall): VoiceBoard[] =>
  boards.map(({ title, markdown, visual }) => ({
    title,
    markdown,
    ...(visual ? { visual } : {}),
  }));
/** What each finished call showed, until the computer has it. */
export const shownIn = new Map<string, VoiceBoard[]>();
/** Whether a tool belongs to a reply the learner already spoke over. An id that
 * names no reply says nothing: only the silence after the interruption holds it,
 * or one interruption could keep the board empty for the rest of the call. */
export function tooLate(
  { turns, cut, hushed }: LiveCall,
  event?: number,
): boolean {
  if (cut === null || (event !== undefined && event > cut)) return false;
  return (
    hushed ||
    turns.some((turn) => turn.role === "tutor" && turn.event === event)
  );
}
export type LiveEvent =
  | { type: "message"; role: VoiceTurn["role"]; text: string; event: number }
  /** The next few words of a reply, as the tutor writes them. */
  | { type: "part"; text: string; event: number }
  /** The learner interrupted: only this much of the reply was heard. */
  | { type: "correction"; text: string; original?: string; event: number }
  /** `event`: the reply that asks for it. */
  | { type: "board"; board: VoiceBoardRequest; now?: number; event?: number }
  /** Time went on: some boards may be due. */
  | { type: "tick"; captions: Captions; now: number }
  /** The learner spoke over the tutor: what was coming will not be explained. */
  | { type: "interrupted" };

/** The least a board stays in sight, however soon the tutor asks for the next. */
const IN_SIGHT_MS = 4000;
/** Whether the next board would take away one the learner had no time to see. */
function tooSoon(state: LiveCall, next: LiveBoard, now: number): boolean {
  const last = state.boards.at(-1);
  // A formula that joins the drawing leaves it there.
  if (!last || (next.visual && next.visual === last.visual)) return false;
  // Once they speak, what they need is the answer.
  if (timesSpoken(state) > (last.answers ?? 0)) return false;
  return now - (last.shown ?? -Infinity) < IN_SIGHT_MS;
}

export function liveCall(state: LiveCall, action: LiveEvent): LiveCall {
  if (action.type === "tick") {
    // In order: one that is not due holds the ones after it.
    const [next, ...rest] = state.coming;
    if (
      !next ||
      !voiceReached(action.captions, next.since, action.now) ||
      tooSoon(state, next, action.now)
    )
      return state;
    const board = { ...next, answers: timesSpoken(state), shown: action.now };
    return { ...state, boards: [...state.boards, board], coming: rest };
  }
  if (action.type === "interrupted")
    return {
      ...state,
      coming: [],
      cut: lastReply(state)?.event ?? -1,
      hushed: true,
    };
  if (action.type === "board") {
    if (tooLate(state, action.event)) return state;
    const markdown = action.board.markdown.trim().slice(0, 4000);
    // A drawing nobody can read leaves its formula, or nothing.
    const visual = action.board.joins
      ? (state.coming.at(-1) ?? state.boards.at(-1))?.visual
      : readVisual(action.board.visual)
        ? action.board.visual
        : null;
    if (!markdown && !visual) return state;
    // After the learner's words it opens the next reply: nothing to wait for.
    const reply =
      state.turns.at(-1)?.role === "tutor" ? state.turns.at(-1) : undefined;
    return {
      ...state,
      hushed: false,
      coming: [
        ...state.coming,
        {
          title: action.board.title.trim().slice(0, 120),
          markdown,
          ...(visual ? { visual } : {}),
          ...(action.board.scene ? { scene: action.board.scene } : {}),
          since: {
            event: reply?.event ?? -1,
            at: reply?.text.length ?? 0,
            letters: letterCount(reply?.text ?? ""),
            asked: action.now ?? 0,
            said: lettersWritten(state),
            answers: timesSpoken(state),
          },
        },
      ],
    };
  }
  // The tutor speaks again. The learner's own words are not enough, since a tool
  // of the reply that was cut can still follow them.
  if (
    state.hushed &&
    (action.type === "part" ||
      (action.type === "message" && action.role === "tutor")) &&
    action.event > (state.cut ?? -1)
  )
    return liveCall({ ...state, hushed: false }, action);
  if (action.type === "part") {
    if (state.unheard.includes(action.event)) return state;
    const known = state.turns.findLast(
      (turn) => turn.role === "tutor" && turn.event === action.event,
    );
    // The finished reply came first: a late piece adds nothing.
    if (known && known.raw === undefined) return state;
    const raw = (known?.raw ?? "") + action.text;
    const turn = {
      role: "tutor" as const,
      // A mark still being written must not flash on screen.
      text: spokenText(raw.replace(/\[[^\]]*$/, "")),
      event: action.event,
      raw,
    };
    return {
      ...state,
      turns: known
        ? state.turns.map((other) => (other === known ? turn : other))
        : [...state.turns, turn],
    };
  }
  const text = spokenText(action.text);
  if (action.type === "correction") {
    // It covers one piece of the reply; what was said before a drawing stays.
    const original = spokenText(action.original ?? "");
    const heard = (whole: string) => {
      const at = original ? whole.lastIndexOf(original) : -1;
      return at > 0 ? `${whole.slice(0, at)}${text}`.trim() : text;
    };
    const turns = state.turns
      .map((turn) =>
        turn.role === "tutor" && turn.event === action.event
          ? {
              role: turn.role,
              event: turn.event,
              text: heard(turn.text),
              corrected: true as const,
            }
          : turn,
      )
      .filter((turn) => turn.text);
    const length =
      turns.findLast(
        ({ role, event }) => role === "tutor" && event === action.event,
      )?.text.length ?? 0;
    // A shorter reply: what comes after it is still after the board.
    const lettersOf = (list: LiveTurn[]) =>
      letterCount(
        list.findLast(
          ({ role, event }) => role === "tutor" && event === action.event,
        )?.text ?? "",
      );
    const kept = lettersOf(turns);
    const lost = lettersOf(state.turns) - kept;
    const written = lettersWritten({ ...state, turns });
    const fit = (board: LiveBoard): LiveBoard => {
      const { event, at, letters, said = 0 } = board.since;
      const same = event === action.event;
      // Only what was taken away before the board changes its count.
      const gone = same
        ? Math.max(0, letters - kept)
        : event > action.event
          ? lost
          : 0;
      return {
        ...board,
        since: {
          ...board.since,
          at: same ? Math.min(at, length) : at,
          said: Math.max(0, Math.min(said - gone, written)),
        },
      };
    };
    return {
      ...state,
      turns,
      // Only for a whole reply: an empty piece leaves the rest of it.
      unheard:
        text ||
        turns.some(
          ({ role, event }) => role === "tutor" && event === action.event,
        )
          ? state.unheard
          : [...state.unheard, action.event],
      boards: state.boards.map(fit),
      coming: state.coming.map(fit),
    };
  }
  // The same reply can be sent again, whole or in the pieces a drawing cut it
  // into: complete the turn instead of repeating it.
  const known = state.turns.findLast(
    (turn) => turn.role === action.role && turn.event === action.event,
  );
  // The whole reply can come after what was heard of it.
  if (
    known?.corrected ||
    (action.role === "tutor" && state.unheard.includes(action.event))
  )
    return state;
  // A silent turn arrives as "...".
  const silent = !/[\p{L}\p{N}]/u.test(text);
  if (!known)
    return silent
      ? state
      : {
          ...state,
          turns: [
            ...state.turns,
            { role: action.role, text, event: action.event },
          ],
        };
  const flat = (value: string) => value.replace(/\s+/g, " ").trim();
  const whole =
    silent || flat(known.text).includes(flat(text))
      ? known.text
      : flat(text).startsWith(flat(known.text))
        ? text
        : `${known.text} ${text}`;
  return {
    ...state,
    turns: state.turns
      .map((turn) =>
        turn === known
          ? { role: turn.role, event: turn.event, text: whole }
          : turn,
      )
      .filter((turn) => /[\p{L}\p{N}]/u.test(turn.text)),
  };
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

/** A pause left open would use up the learner's minutes in silence. */
export const PAUSE_LIMIT = 240;
export const PAUSE_WARNING = 60;
/** The service ends every call here (`max_duration_seconds` on the computer). */
export const CALL_LIMIT = 1200;

export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** What the learner sends to the study session, only when they ask to. */
export function followUp(
  topic: string,
  unclear: string[],
  language: VoiceLanguage = "es",
): string {
  const points = unclear.map((item) => `- ${item}`).join("\n");
  return language === "en"
    ? `I talked through "${topic}" with the voice tutor, and this is still open for me:\n${points}\n\nHelp me work it out, starting from the basics.`
    : `Conversé por voz sobre «${topic}» y esto me quedó pendiente:\n${points}\n\nAyúdame a resolverlo, empezando por lo más básico.`;
}

export const REMOTE_UNCONFIRMED =
  "It is gone from your computer. ElevenLabs could not confirm that it deleted its copy.";
/** Why a session, written or spoken, was not deleted. A computer from before this existed
 * refuses the request itself, with these words. */
export function deleteFailure(error: unknown): string {
  if (
    error instanceof RpcError &&
    error.status === 403 &&
    error.message === "Request unavailable on mobile"
  )
    return "Update LearnHarness on your computer to delete this from here.";
  return error instanceof Error ? error.message : "Try again.";
}
