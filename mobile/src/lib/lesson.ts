/** The scenes prepared for a call. The computer writes them before it starts;
 * this phone decides which can be drawn, tells the tutor about those, and keeps
 * an answer hidden until its question was answered. */
import { round } from "./construction";
import { readVisual, reportPlane, type Point } from "./visual";
import {
  boardOf,
  lettersWritten,
  timesSpoken,
  tooLate,
  type LiveCall,
  type VoiceBoardRequest,
  type VoiceLanguage,
} from "./voice";

export interface Scene {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  shows: string;
  /** How to say it aloud. Missing in scenes from an older computer. */
  explain: string;
  /** The question it leaves open. */
  ask: string;
  /** The scene whose question this one answers. */
  after: string;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const drawable = ({ tool, args }: Pick<Scene, "tool" | "args">) =>
  tool === "show_on_screen"
    ? !!text(args.markdown).trim()
    : tool === "draw_plane"
      ? reportPlane(args).drawn
      : !!readVisual({ tool, ...args });

/** A scene that cannot be drawn goes, and with it the ones that answer it. */
export function readScenes(value: unknown): Scene[] {
  const scenes: Scene[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    if (!raw || typeof raw !== "object" || !raw.args) continue;
    const scene: Scene = {
      id: text(raw.id),
      tool: text(raw.tool),
      args: raw.args,
      shows: text(raw.shows),
      explain: text(raw.explain),
      ask: text(raw.ask),
      after: text(raw.after),
    };
    if (!scene.id || !drawable(scene)) continue;
    if (scene.after && !scenes.some(({ id }) => id === scene.after)) continue;
    scenes.push(scene);
  }
  return scenes;
}

const INK = { main: "gold", second: "blue", muted: "gray" };
/** Each figure by what the learner sees, so the tutor can point at it. */
function figures(tool: string, args: Record<string, unknown>): string {
  const visual = readVisual({ tool, ...args });
  if (visual?.kind === "bars")
    return visual.items
      .map(({ label, before, value }) =>
        [label, before === null ? "" : `${round(before)} →`, round(value)]
          .filter(Boolean)
          .join(" "),
      )
      .join(", ");
  if (visual?.kind === "flow") return visual.steps.join(" → ");
  if (visual?.kind !== "plane") return "";
  const at = ({ x, y }: Point) => `(${round(x)}, ${round(y)})`;
  return visual.shapes
    .map((shape) =>
      [
        shape.dashed ? "dashed" : "",
        INK[shape.tone],
        shape.kind === "image" ? "curve" : shape.kind,
        shape.label,
        shape.kind === "arrow" || shape.kind === "segment"
          ? `from ${at(shape.from)} to ${at(shape.to)}`
          : shape.kind === "point"
            ? `at ${at(shape.at)}`
            : "",
      ]
        .filter(Boolean)
        .join(" "),
    )
    .join("; ");
}
/** What is in sight, in the tutor's terms. */
function sight({ tool, args }: Scene): string {
  const maths = text(tool === "show_on_screen" ? args.markdown : args.latex)
    .replace(/\s+/g, " ")
    .trim();
  const seen = figures(tool, args);
  return [
    seen && `In sight: ${seen}.`,
    tool === "draw_plane" ? reportPlane(args).text.replace("Drawn. ", "") : "",
    maths && `LaTeX: ${maths}`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The list the tutor chooses from. Null when there is nothing to choose. */
export function catalogue(
  scenes: Scene[],
  language: VoiceLanguage,
): string | null {
  if (!scenes.length) return null;
  const say = (es: string, en: string) => (language === "en" ? en : es);
  return (
    scenes
      .map((scene) =>
        [
          `${scene.id}: ${text(scene.args.title)}. ${scene.shows}`,
          sight(scene),
          scene.ask && `${say("Pregunta", "Question")}: ${scene.ask}`,
          scene.after &&
            say(
              `Responde a la pregunta de ${scene.after}: solo después de que conteste.`,
              `Answers the question of ${scene.after}: only after they answer.`,
            ),
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n")
      // Stored text must not open a template variable.
      .replace(/\{\{/g, "{ {")
      .replace(/\}\}/g, "} }")
  );
}

export const INTERRUPTED =
  "Not shown: the learner interrupted. Answer them first, then show it.";
/** About one sentence. */
const EXPLAINED = 60;
/** A tutor that only insists would never get to speak. */
const HOLDS = 3;
/** The board still waiting for its explanation, prepared or not. Asked for back to back, two
 * scenes come on screen together and the learner only ever sees the second. */
function unexplained(call: LiveCall): string | null {
  // Going back to a scene asks for nothing: only its first time counts.
  const last = [...call.boards, ...call.coming].findLast(
    ({ scene }, index, all) =>
      !scene || all.findIndex((other) => other.scene === scene) === index,
  );
  if (!last || timesSpoken(call) > (last.since.answers ?? 0)) return null;
  return lettersWritten(call) - (last.since.said ?? 0) < EXPLAINED
    ? last.title
    : null;
}
/** Answers show_scene. Without a board, the one in sight stays. Only what came
 * on screen counts as shown: an interruption can drop a board asked for. */
export function openScene(
  scenes: Scene[],
  call: LiveCall,
  input: Record<string, unknown>,
  /** The reply that asks for it. */
  event?: number,
  /** How many times each scene was held back in this call. */
  held: Map<string, number> = new Map(),
): { text: string; board?: VoiceBoardRequest } {
  if (tooLate(call, event)) return { text: INTERRUPTED };
  const scene = scenes.find(({ id }) => id === input.id);
  if (!scene)
    return {
      text: `Not shown: there is no such scene. ${
        scenes.length
          ? `There are ${scenes.map(({ id }) => id).join(", ")}.`
          : "Draw it yourself."
      }`,
    };
  const seen = (id: string) => call.boards.find((board) => board.scene === id);
  const coming = (id: string) => call.coming.some(({ scene }) => scene === id);
  const fresh = !seen(scene.id) && !coming(scene.id);
  if (scene.after && fresh) {
    const asked = seen(scene.after);
    if (!asked && coming(scene.after))
      return { text: "Not shown: the learner has not answered yet." };
    if (!asked)
      return {
        text: `Not shown: it gives away the answer to ${scene.after}. Show ${scene.after} and ask first.`,
      };
    if (timesSpoken(call) <= (asked.answers ?? 0))
      return { text: "Not shown: the learner has not answered yet." };
    if (!text(input.learner_answer).trim())
      return {
        text: "Not shown: the learner has not answered yet. Help them with what is on the board.",
      };
  }
  const waiting = fresh ? unexplained(call) : null;
  const holds = held.get(scene.id) ?? 0;
  if (waiting !== null && holds < HOLDS) {
    held.set(scene.id, holds + 1);
    return {
      text: `Not shown yet. Speak now: explain "${waiting || "the board"}" first, and do not draw this one yourself.`,
    };
  }
  return {
    text: [
      `On the board: ${text(scene.args.title)}.`,
      sight(scene),
      // Once: a learner who is lost needs other words, not the same ones.
      fresh && scene.explain && `Explain it: ${scene.explain}`,
    ]
      .filter(Boolean)
      .join(" "),
    board: { ...boardOf(scene.tool, scene.args), scene: scene.id },
  };
}
