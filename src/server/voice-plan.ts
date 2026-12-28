/** The lesson plan for one voice call. The tutor answers without thinking first,
 * to keep the talk quick, so the thinking happens here, before the call. */
import { inertPlan, voicePlanPrompt, type VoiceLanguage } from "../core/voice.ts";
import { piEngineForSpec } from "../agent/models.ts";
import { runSubagent } from "../agent/subagents/pi-run.ts";
import { effectiveSettings } from "./stores.ts";

export interface VoicePlanRequest { topic: string; brief: string; language: VoiceLanguage; signal: AbortSignal }
/** Returns the plan's text, or throws. */
export type VoicePlanner = (request: VoicePlanRequest) => Promise<string>;

/** Counted from the moment the phone asks. A plan took 16–19 s to write; the
 * phone's gateway gives up on the whole request at 30 s. */
export const PLAN_WAIT_MS = 25_000;

/** Only these reasons are logged: a provider's own message can carry the lesson. */
class NoPlan extends Error {}

const strongPlanner: VoicePlanner = async ({ topic, brief, language, signal }) => {
	const spec = effectiveSettings().models.strong;
	if (!spec) throw new NoPlan("no strong model is set");
	const { system, prompt } = voicePlanPrompt(topic, brief, language);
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
export async function planVoiceCall(request: VoicePlanRequest, planner: VoicePlanner = strongPlanner): Promise<string | null> {
	const started = Date.now();
	const seconds = () => ((Date.now() - started) / 1000).toFixed(1);
	let stop = () => {};
	const stopped = new Promise<never>((_, reject) => {
		stop = () => reject(new NoPlan("the wait ended"));
		if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop, { once: true });
	});
	try {
		// A model that ignores the signal must not hold the call either.
		const plan = inertPlan(await Promise.race([planner(request), stopped]), request.language);
		if (!plan) throw new NoPlan("the plan was incomplete");
		console.info(`[voice] plan ready in ${seconds()} s`);
		return plan;
	} catch (error) {
		console.warn(`[voice] no plan after ${seconds()} s: ${error instanceof NoPlan ? error.message : "the model failed"}`);
		return null;
	} finally { request.signal.removeEventListener("abort", stop); }
}
