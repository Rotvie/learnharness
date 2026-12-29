/** The lesson for one voice call. The tutor answers without thinking first,
 * to keep the talk quick, so the thinking happens here, before the call. */
import { createHash } from "node:crypto";
import { BOARD_TOOLS, inertPlan, voicePlanPrompt, type VoiceLanguage } from "../core/voice.ts";
import { readLesson, usable, type VoiceLesson } from "../core/voice-lesson.ts";
import { piEngineForSpec } from "../agent/models.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import { effectiveSettings } from "./stores.ts";

export interface VoicePlanRequest { topic: string; brief: string; language: VoiceLanguage; signal: AbortSignal; /** Also the boards, which take longer. */ scenes?: boolean }
/** Returns the text of the plan, and of the scenes if asked, or throws. */
export type VoicePlanner = (request: VoicePlanRequest) => Promise<string>;

/** Counted from the moment the phone asks. A plan took 16–19 s to write; the
 * phone's gateway gives up on the whole request at 30 s. */
export const PLAN_WAIT_MS = 25_000;

/** Only these reasons are logged: a provider's own message can carry the lesson. */
class NoPlan extends Error {}

const strongPlanner: VoicePlanner = async ({ topic, brief, language, signal, scenes }) => {
	const spec = effectiveSettings().models.strong;
	if (!spec) throw new NoPlan("no strong model is set");
	const { system, prompt } = voicePlanPrompt(topic, brief, language, scenes);
	const { text, newMessages } = await runSubagent([], {
		engine: piEngineForSpec({ provider: spec.provider, id: spec.id, thinkingLevel: "low" }, false),
		systemPrompt: system, prompt, abortSignal: signal,
		// The learner is waiting on the phone: it does not queue behind background work.
		bypassWorkerRequestAdmission: true,
	});
	if (newMessages.some(message => message.role === "assistant" && message.stopReason === "length")) throw new NoPlan("the plan was cut short");
	return text;
};

/** A plan that is late, broken or incomplete is left out, and the call goes on without it. */
export async function planVoiceCall(request: VoicePlanRequest, planner: VoicePlanner = strongPlanner): Promise<VoiceLesson> {
	const started = Date.now();
	const seconds = () => ((Date.now() - started) / 1000).toFixed(1);
	let stop = () => {};
	const stopped = new Promise<never>((_, reject) => {
		stop = () => reject(new NoPlan("the wait ended"));
		if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop, { once: true });
	});
	try {
		// A model that ignores the signal must not hold the call either.
		const written = readLesson(await Promise.race([planner(request), stopped]), BOARD_TOOLS);
		const plan = inertPlan(written.plan, request.language);
		if (!plan) throw new NoPlan("the plan was incomplete");
		console.info(`[voice] plan ready in ${seconds()} s${request.scenes ? `, ${written.scenes.length} scenes` : ""}`);
		return usable(plan, request.scenes ? written.scenes : []);
	} catch (error) {
		console.warn(`[voice] no plan after ${seconds()} s: ${error instanceof NoPlan ? error.message : "the model failed"}`);
		return usable(null, []);
	} finally { request.signal.removeEventListener("abort", stop); }
}

/** Writing the boards took about 45 s. The phone shows the wait and can skip it. */
const LESSON_LIMIT_MS = 120_000;
/** How long one request waits before telling the phone to ask again. */
const LESSON_POLL_MS = 18_000;
/** The first answer comes at once: from then on the phone can ask to start without it. */
const LESSON_FIRST_MS = 1_500;
/** A phone that stopped asking left: the work stops. A finished lesson stays a
 * while, for a call that could not connect. */
const LEFT_MS = 45_000, KEEP_MS = 10 * 60_000;
interface Preparation { about: string; stop: AbortController; work: Promise<void>; lesson?: VoiceLesson; dropped?: true; expiry?: ReturnType<typeof setTimeout> }
/** Shared by every Next route module. */
const preparations = (globalThis as typeof globalThis & { __lhVoiceLessons?: Map<string, Preparation> }).__lhVoiceLessons ??= new Map<string, Preparation>();

function drop(key: string, job: Preparation): void {
	clearTimeout(job.expiry);
	job.dropped = true;
	job.stop.abort();
	if (preparations.get(key) === job) preparations.delete(key);
}
export const knownVoiceLesson = (key: string): boolean => preparations.has(key);
export const dropVoiceLesson = (key: string): void => { const job = preparations.get(key); if (job) drop(key, job); };

/** The lesson the phone calls `key`, started by the first request that names it.
 * Null while it is still being written, or if it is no longer wanted. */
export async function preparedVoiceLesson(key: string, request: Omit<VoicePlanRequest, "signal" | "scenes">, planner?: VoicePlanner, { limit = LESSON_LIMIT_MS, poll = preparations.has(key) ? LESSON_POLL_MS : LESSON_FIRST_MS, left = LEFT_MS } = {}): Promise<VoiceLesson | null> {
	const about = createHash("sha256").update(JSON.stringify([request.topic, request.brief, request.language])).digest("hex");
	let job = preparations.get(key);
	// The same name for another lesson: the older one is no longer wanted.
	if (job && job.about !== about) { drop(key, job); job = undefined; }
	if (!job) {
		const stop = new AbortController();
		const late = setTimeout(() => stop.abort(), limit);
		const started: Preparation = { about, stop, work: Promise.resolve() };
		started.work = planVoiceCall({ ...request, signal: stop.signal, scenes: true }, planner)
			.then(lesson => { started.lesson = lesson; }).finally(() => clearTimeout(late));
		preparations.set(key, job = started);
	}
	const mine = job;
	const expire = (after: number) => { clearTimeout(mine.expiry); mine.expiry = setTimeout(() => drop(key, mine), after); mine.expiry.unref?.(); };
	expire(poll + left);
	let timer: ReturnType<typeof setTimeout>;
	await Promise.race([mine.work, new Promise<void>(resolve => { timer = setTimeout(resolve, poll); })]).finally(() => clearTimeout(timer));
	if (mine.dropped) return null;
	if (!mine.lesson) { expire(left); return null; }
	// One that failed is not kept: the next try starts it again.
	if (mine.lesson.plan) expire(KEEP_MS); else drop(key, mine);
	return mine.lesson;
}
