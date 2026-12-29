/** The scenes prepared for a call. The computer writes them before it starts;
 * this phone decides which can be drawn, tells the tutor about those, and keeps
 * an answer hidden until its question was answered. */
import { round } from "./construction";
import { readVisual, reportPlane, type Point } from "./visual";
import {
  boardOf,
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
/** Answers show_scene. Without a board, the one in sight stays. Only what came
 * on screen counts as shown: an interruption can drop a board asked for. */
export function openScene(
  scenes: Scene[],
  call: LiveCall,
  input: Record<string, unknown>,
  /** The reply that asks for it. */
  event?: number,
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
  if (scene.after && !seen(scene.id) && !coming(scene.id)) {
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
        text: "Not shown: write in learner_answer what the learner answered.",
      };
  }
  return {
    text: `On the board: ${text(scene.args.title)}. ${sight(scene)}`.trim(),
    board: { ...boardOf(scene.tool, scene.args), scene: scene.id },
  };
}
