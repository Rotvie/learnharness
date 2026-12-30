/** The material of a voice lesson, prepared before the call: the plan the tutor
 * follows and the scenes it can put on the board. The tutor answers without
 * thinking first, so the examples, the numbers and the drawings are worked out
 * here, and the call is left for explaining and listening. */

/** One board, ready to be shown. The phone has the last word on whether it can
 * be drawn. */
export interface VoiceScene {
	id: string;
	/** The board tool that draws it, with its arguments. */
	tool: string;
	args: Record<string, unknown>;
	/** What it lets the learner see. */
	shows: string;
	/** How to say it aloud: what each symbol is, what happens and why. */
	explain?: string;
	/** The question it leaves open, if any. */
	ask?: string;
	/** The scene whose question this one answers: it stays hidden until then. */
	after?: string;
}
export interface VoiceLesson { plan: string | null; scenes: VoiceScene[] }

export const SCENE_LIMIT = 8;
/** What the learner's phone can hold on one board. */
const ARGS_LIMIT = 4000;
const ID = /^[a-z][a-z0-9_-]{0,15}$/i;

const text = (value: unknown, limit: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";

/** Reads what the model wrote: the plan, then the scenes between their tags. A
 * scene that cannot be used is left out with the ones that answer it. */
export function readLesson(output: string, tools: readonly string[]): { plan: string; scenes: VoiceScene[] } {
	const [plan, rest = ""] = output.split(/<scenes>/i, 2);
	let list: unknown;
	try { list = JSON.parse(rest.split(/<\/scenes>/i)[0]!.replace(/^\s*```(?:json)?|```\s*$/g, "")); } catch { list = []; }
	const scenes: VoiceScene[] = [];
	for (const item of Array.isArray(list) ? list as Record<string, unknown>[] : []) {
		if (scenes.length === SCENE_LIMIT) break;
		if (!item || typeof item !== "object") continue;
		const { id, tool, args } = item;
		if (typeof id !== "string" || !ID.test(id) || scenes.some(scene => scene.id === id) || typeof tool !== "string" || !tools.includes(tool)) continue;
		if (!args || typeof args !== "object" || Array.isArray(args) || JSON.stringify(args).length > ARGS_LIMIT || !text((args as Record<string, unknown>).title, 120)) continue;
		const ask = text(item.ask, 400), after = text(item.after, 16), explain = text(item.explain, 900);
		// Without the scene that asks, nobody could tell when to show the answer.
		if (after && !scenes.some(scene => scene.id === after && scene.ask)) continue;
		// Whatever drawing happens to be there may be about something else: a
		// prepared scene looks the same wherever the talk opens it.
		const alone = tool === "show_on_screen" ? { ...args, with_drawing: false } : args;
		scenes.push({ id, tool, args: alone as Record<string, unknown>, shows: text(item.shows, 400), ...(explain ? { explain } : {}), ...(ask ? { ask } : {}), ...(after ? { after } : {}) });
	}
	return { plan: plan!.trim(), scenes };
}

/** Added to what the strong model is asked for a plan. `tools` are the board's
 * own definitions, so a scene is written exactly as the tutor would. */
export function scenePrompt(tools: readonly { name: string; description: string; parameters: unknown }[]): string {
	return `After the plan, write the scenes the tutor will put on the board, between <scenes> and </scenes>, as a JSON array and nothing else:
[{"id":"s1","tool":"draw_plane","args":{...},"shows":"one sentence: what this lets the learner see","explain":"two to four sentences to say aloud","ask":"the open question it leaves, or empty","after":"id of the earlier scene whose question this one answers, or empty"}]

Five to seven scenes. They tell one story around a single small example that runs from the first scene to the last. Name the scenes of each step in the plan, as in "(s2, s3)".
- Work out every number first. What is drawn, written and said must use the same numbers in the same unit: if the drawing shows a unit vector, the formula and the plan speak of that unit vector.
- The learner reads the mathematics while hearing it. The scene that introduces a matrix, a vector or a formula writes it, and every drawing carries in latex the mathematics it shows. It is read on a phone: at most about 30 visible characters per row and three rows, using \\begin{aligned} for more than one.
- explain teaches the scene to someone who has not seen it before: what each symbol is, what happens to the numbers, and why it has to be so: a rule comes with its reason. Formulas go in words. A conclusion the learner could reach alone is left for ask, not told. Say only what is true as said: if a rule holds under a condition, name the condition.
- ask is one question, never a list of them, and explain does not answer it.
- Each scene stands alone: everything its explanation and its question rely on is on that board, including who each symbol belongs to. The answer to its own question is not.
- A calculation or a comparison goes in show_on_screen as a Markdown table: three columns and five rows at most, words as headers, the sum in the cell, as in 16 − 7 = 9. A row holds at most 26 visible characters in all, or a phone cuts it: no matrices and no chains of equalities in a cell. Inside a table write \\mid or \\parallel, never a vertical bar.
- In draw_bars, before is only for a value that really changes to the new one, never for a gradient or a single training step.
- One new thing per scene. To take a drawing one step further, repeat its shapes exactly and add the new ones.
- By the middle, a scene shows the answer to what the learner came to understand and why it holds. In the next one, ask is to explain the whole idea in their own words: its board has the example without the conclusion, and its explain only sets it up. The ones after it say where the idea fails or what it is for. A talk that ends early still got there.
- At most two scenes have after: the ones that give away the answer to a question worth waiting for. Never put that answer in the title, the labels, the formula or shows of a scene without it.
- Draw a circle and where a matrix takes it with image, never with a formula.
- JSON escapes a backslash as \\\\.

args follow these tools exactly:
${JSON.stringify(tools)}`;
}

/** A plan can come alone; scenes without a plan cannot, since its steps call them. */
export const usable = (plan: string | null, scenes: VoiceScene[]): VoiceLesson => ({ plan, scenes: plan ? scenes : [] });
