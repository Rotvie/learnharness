/** Voice sessions: held on the paired phone, listed on both. This computer keeps the ElevenLabs key,
 * owns the agent and mints one short-lived token per call; audio goes straight
 * from the phone to ElevenLabs. The finished call is read back by its id, so a
 * phone that dies mid-call loses nothing. */
import { createHash, randomUUID } from "node:crypto";
import { readConversation, readShown, voiceAgentConfig, voiceBrief, voiceEarlier, voiceFollowUp, voiceVariables, VOICE_LANGUAGES, VOICE_TOPIC_LIMIT, type VoiceLanguage, type VoiceRecap, type VoiceRecord, type VoiceSummary } from "../core/voice.ts";
import { voiceStore } from "../store/voice.ts";
import { slotsConfigured } from "../core/settings.ts";
import type { ChatInput } from "../core/input-events.ts";
import { getChat } from "./chats.ts";
import { handleChatInput } from "./chat-handler.ts";
import { MobileInputError, prepareMobileAction } from "./mobile-session-input.ts";
import { createNativeSession } from "./mobile-sessions.ts";
import { stores } from "./stores.ts";
import { keyValue } from "./keys.ts";
import { dropVoiceLesson, knownVoiceLesson, PLAN_WAIT_MS, planVoiceCall, preparedVoiceLesson, type VoicePlanner } from "./voice-plan.ts";
import type { VoiceLesson } from "../core/voice-lesson.ts";

const API = "https://api.elevenlabs.io";
/** "David": Latin American Spanish, made for step-by-step teaching. */
const VOICE = { id: "dQ0C8BEdKF2odmELvNee", owner: "2d6237506f7d86cc72d7d8f454f94d0760c71ca60d3d7ffa7cc72c1f35227db3", name: "LearnHarness tutor" };
/** "Matilda": American English, one of ElevenLabs' default voices, so no account has to add it. */
const ENGLISH_VOICE = "XrExE9yKIg1WjnnlVkGX";
/** One of ElevenLabs' default voices, for accounts that cannot add library voices. */
const FALLBACK_VOICE = "EXAVITQu4vr4xnSDxMaL";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

class VoiceError extends Error {
	constructor(message: string, readonly status: number, readonly upstream?: number) { super(message); }
}
async function api(method: string, route: string, body?: unknown, patience = 20_000): Promise<Record<string, unknown>> {
	const key = keyValue("ELEVENLABS_API_KEY");
	if (!key) throw new VoiceError("Add your ElevenLabs key on the computer: Settings → Providers.", 503);
	let response: Response;
	try {
		response = await fetch(`${API}${route}`, {
			method, signal: AbortSignal.timeout(patience),
			headers: { "xi-api-key": key, "content-type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
	} catch { throw new VoiceError("The computer could not reach ElevenLabs. Check its internet connection.", 502); }
	if (response.ok) return await response.json().catch(() => ({})) as Record<string, unknown>;
	const detail = (await response.text()).slice(0, 500);
	console.error(`[voice] ElevenLabs ${method} ${route.split("?")[0]} ${response.status}: ${detail}`);
	// Nothing left to spend also comes as a 401, so it is told apart from a refused key.
	const spent = response.status === 402 || (response.status === 401 ? /quota_exceeded/ : /quota|credit/i).test(detail);
	const reason = spent ? "Your ElevenLabs minutes have run out."
		: response.status === 401 ? "ElevenLabs refused the key. Check it, and its ElevenAgents permission, on the computer."
			: response.status === 429 ? "ElevenLabs is busy. Try again in a moment."
				: `ElevenLabs could not do this (${response.status}).`;
	throw new VoiceError(reason, 502, spent ? 402 : response.status);
}
async function respond(run: () => Promise<Response>): Promise<Response> {
	try { return await run(); }
	catch (error) {
		if (error instanceof VoiceError) return Response.json({ error: error.message }, { status: error.status });
		throw error;
	}
}

async function chooseVoice(language: VoiceLanguage): Promise<string> {
	if (language === "en") return ENGLISH_VOICE;
	try {
		const added = await api("POST", `/v1/voices/add/${VOICE.owner}/${VOICE.id}`, { new_name: VOICE.name });
		return typeof added.voice_id === "string" ? added.voice_id : VOICE.id;
	} catch (error) {
		if (error instanceof VoiceError && error.upstream) return FALLBACK_VOICE;
		throw error;
	}
}
/** Work in progress, shared by every Next route module: the route that deletes
 * must see what the others are doing. */
interface VoiceWork { starting: Map<string, Promise<unknown>>; reading: Map<string, Promise<VoiceRecord | null>>; sending: Map<string, Promise<string>>; tried: Map<string, number> }
const { starting, reading, sending, tried } = (globalThis as typeof globalThis & { __lhVoiceWork?: VoiceWork }).__lhVoiceWork ??= { starting: new Map(), reading: new Map(), sending: new Map(), tried: new Map() };

const preparing = new Map<VoiceLanguage, Promise<string>>();
/** Creates each language's agent once, and updates it when this app's definition changes. */
function ensureAgent(language: VoiceLanguage): Promise<string> {
	const running = preparing.get(language);
	if (running) return running;
	const run = (async () => {
		const hash = createHash("sha256").update(JSON.stringify([voiceAgentConfig("", language), language === "en" ? ENGLISH_VOICE : VOICE])).digest("hex");
		const saved = voiceStore.agent(language);
		if (saved?.hash === hash) return saved.agentId;
		const config = voiceAgentConfig(await chooseVoice(language), language);
		let agentId = saved?.agentId;
		if (agentId) {
			try { await api("PATCH", `/v1/convai/agents/${agentId}`, config); }
			catch (error) {
				if (!(error instanceof VoiceError) || error.upstream !== 404) throw error;
				agentId = undefined;
			}
		}
		if (!agentId) {
			const created = await api("POST", "/v1/convai/agents/create", config);
			if (typeof created.agent_id !== "string") throw new VoiceError("ElevenLabs did not create the tutor.", 502);
			agentId = created.agent_id;
		}
		voiceStore.saveAgent(language, { agentId, hash });
		return agentId;
	})().finally(() => preparing.delete(language));
	preparing.set(language, run);
	return run;
}
async function mintToken(language: VoiceLanguage): Promise<{ token: string; issuedId?: string }> {
	const mint = async () => api("GET", `/v1/convai/conversation/token?agent_id=${encodeURIComponent(await ensureAgent(language))}`);
	let minted: Record<string, unknown>;
	try { minted = await mint(); }
	catch (error) {
		// The agent was deleted on ElevenLabs, or the key now belongs to another account.
		if (!(error instanceof VoiceError) || error.upstream !== 404) throw error;
		voiceStore.saveAgent(language, { agentId: voiceStore.agent(language)?.agentId ?? "", hash: "" });
		minted = await mint();
	}
	if (typeof minted.token !== "string") throw new VoiceError("ElevenLabs returned no call token.", 502);
	return { token: minted.token, ...(typeof minted.conversation_id === "string" ? { issuedId: minted.conversation_id } : {}) };
}

/** Asked before a wait, so nobody waits for a lesson that cannot be given. An
 * account that cannot be read says nothing: the call itself will tell.
 * The account only counts the plan's credits, not a prepaid top-up, so once the
 * plan is spent one letter is spoken (one credit): only a refusal ends it here. */
async function checkMinutes(): Promise<void> {
	let plan: Record<string, unknown>;
	try { plan = await api("GET", "/v1/user/subscription", undefined, 5_000); } catch { return; }
	const { character_count: used, character_limit: limit, next_character_count_reset_unix: reset } = plan;
	if (typeof used !== "number" || typeof limit !== "number" || used < limit || plan.can_extend_character_limit === true) return;
	try {
		await api("POST", `/v1/text-to-speech/${ENGLISH_VOICE}`, { text: "a", model_id: "eleven_flash_v2_5" }, 5_000);
		return;
	} catch (error) { if (!(error instanceof VoiceError) || error.upstream !== 402) return; }
	const back = typeof reset === "number" ? ` They come back on ${new Date(reset * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric" })}, or sooner with a top-up on ElevenLabs.` : "";
	throw new VoiceError(`Your ElevenLabs minutes have run out.${back}`, 402);
}

/** The phone's gateway gives up at 30 s. Setting up the tutor is several requests
 * to ElevenLabs; a slow one goes on by itself, and the next try finds it done. */
const START_LIMIT_MS = 28_000;
function inTime<T>(work: Promise<T>, limit: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	return Promise.race([work, new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new VoiceError("ElevenLabs is taking too long. Try again in a moment.", 504)), limit);
	})]).finally(() => clearTimeout(timer));
}

/** Longer than any call can last (`max_duration_seconds`), with room to spare. */
const CALL_OVER_MS = 25 * 60_000;
/** A phone that closed mid-call never reports the end. Reads one such call at
 * a time, and each at most every five minutes: the list is polled often. */
function recoverUnfinished(): void {
	if (reading.size) return;
	const now = Date.now();
	const record = voiceStore.list().find(item => item.conversationId && (item.status === "active" || item.status === "processing")
		&& now - Date.parse(item.startedAt) > CALL_OVER_MS && now - (tried.get(item.id) ?? 0) > 300_000);
	if (!record) return;
	tried.set(record.id, now);
	void settle(record).catch(() => {});
}
export function listVoiceSessions(): Response {
	if (keyValue("ELEVENLABS_API_KEY")) recoverUnfinished();
	return Response.json({
		available: Boolean(keyValue("ELEVENLABS_API_KEY")),
		sessions: voiceStore.list().filter(record => record.conversationId)
			.map(({ id, topic, startedAt, status, seconds }): VoiceSummary => ({ id, topic, startedAt, status, seconds })),
	}, NO_STORE);
}
/** The finished conversation to go on from, then the ones before it, newest first. */
const EARLIER_TALKS = 5;
function earlierTalks(id: string): VoiceRecord[] {
	const first = voiceStore.get(id);
	if (!first) throw new VoiceError("That conversation is no longer on the computer.", 404);
	if (first.status === "lost") throw new VoiceError("That conversation is no longer available on ElevenLabs.", 409);
	if (first.status !== "done") throw new VoiceError("That conversation has no recap yet. Try again in a moment.", 409);
	const talks = [first];
	while (talks.length < EARLIER_TALKS) {
		const before = talks.at(-1)!.continues;
		const next = before && !talks.some(talk => talk.id === before) ? voiceStore.get(before) : null;
		if (!next) break;
		talks.push(next);
	}
	return talks;
}
export function startVoiceSession(request: Request, planner?: VoicePlanner, limit = START_LIMIT_MS): Promise<Response> {
	return respond(async () => {
		const asked = Date.now();
		const body = await request.json().catch(() => null) as { topic?: unknown; chatId?: unknown; fromId?: unknown; language?: unknown; plan?: unknown; lesson?: unknown; skip?: unknown } | null;
		const typed = typeof body?.topic === "string" ? body.topic.trim() : "";
		if (!body || typed.length > VOICE_TOPIC_LIMIT || (body.chatId !== undefined && typeof body.chatId !== "string")) throw new VoiceError(`Expected a topic of up to ${VOICE_TOPIC_LIMIT} characters or a session.`, 400);
		if (body.fromId !== undefined && (typeof body.fromId !== "string" || typed || body.chatId !== undefined)) throw new VoiceError("A conversation to go on from brings its own topic and session.", 400);
		if (body.lesson !== undefined && (typeof body.lesson !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(body.lesson))) throw new VoiceError("Expected a name for the lesson.", 400);
		const earlier = typeof body.fromId === "string" ? earlierTalks(body.fromId) : null;
		const last = earlier?.[0];
		// A phone app from before the choice sends no language, and expects Spanish.
		const language = VOICE_LANGUAGES.find(item => item === (body.language ?? last?.language ?? "es"));
		if (!language) throw new VoiceError("This tutor speaks Spanish or English.", 400);
		const chatId = last ? last.chatId : body.chatId;
		const chat = typeof chatId === "string" ? getChat(chatId) : null;
		if (typeof body.chatId === "string" && !chat) throw new VoiceError("Session not found.", 404);
		const topic = last?.topic || typed || chat?.title || "";
		if (!topic) throw new VoiceError("Choose a topic to talk about.", 400);
		const brief = [
			chat ? voiceBrief(chat.messages, language) : earlier ? "" : language === "en" ? "Free topic: there are no notes." : "Tema libre: no hay notas.",
			earlier ? voiceEarlier(earlier, language) : "",
		].filter(Boolean).join("\n\n");
		// A phone that names its lesson asks again until it is ready. It can also
		// choose to start without it.
		let lesson: VoiceLesson = { plan: null, scenes: [] };
		// Skipping the wait just as the lesson is done must not start a second call.
		const underway = typeof body.lesson === "string" ? starting.get(body.lesson) : undefined;
		if (underway) return Response.json(await underway, NO_STORE);
		if (typeof body.lesson === "string") {
			if (!keyValue("ELEVENLABS_API_KEY")) throw new VoiceError("Add your ElevenLabs key on the computer: Settings → Providers.", 503);
			if (body.skip === true) dropVoiceLesson(body.lesson);
			else {
				if (!knownVoiceLesson(body.lesson)) await checkMinutes();
				const ready = await preparedVoiceLesson(body.lesson, { topic, brief, language }, planner);
				if (!ready) return Response.json({ preparing: true }, NO_STORE);
				lesson = ready;
			}
		}
		const begin = async () => {
			// An app from before that says whether it can wait for a plan: the first ones give up at 20 s.
			const waiting = new AbortController();
			const timer = setTimeout(() => waiting.abort(), PLAN_WAIT_MS);
			let minted: Awaited<ReturnType<typeof mintToken>>;
			try {
				const planning = body.lesson === undefined && body.plan === true && keyValue("ELEVENLABS_API_KEY") ? planVoiceCall({ topic, brief, language, signal: waiting.signal }, planner) : null;
				const [token, planned] = await inTime(Promise.all([mintToken(language), planning]), limit - (Date.now() - asked));
				minted = token;
				if (planned) lesson = planned;
			} finally { clearTimeout(timer); waiting.abort(); }
			const record: VoiceRecord = {
				version: 1, id: `voice_${randomUUID().replaceAll("-", "")}`, topic, language, chatId: chat?.id ?? null, ...(last ? { continues: last.id } : {}),
				startedAt: new Date().toISOString(), conversationId: null, ...(minted.issuedId ? { issuedId: minted.issuedId } : {}), status: "active",
				seconds: 0, turns: [], boards: [], understood: [], unclear: [], ...(lesson.plan ? { plan: lesson.plan } : {}), ...(lesson.scenes.length ? { scenes: lesson.scenes } : {}),
			};
			voiceStore.prune(Date.now() - 86_400_000);
			voiceStore.save(record);
			return { id: record.id, topic, token: minted.token, variables: voiceVariables(topic, brief, language, lesson.plan, last && (language === (last.language ?? "es") ? last.unclear : [])), ...(lesson.scenes.length ? { scenes: lesson.scenes } : {}) };
		};
		const name = body.lesson;
		if (typeof name !== "string") return Response.json(await begin(), NO_STORE);
		// Two requests can also find it ready at once.
		const run = starting.get(name) ?? begin().finally(() => starting.delete(name));
		starting.set(name, run);
		return Response.json(await run, NO_STORE);
	});
}

/** Brings the finished call home. Safe to repeat: a settled record is final.
 * Null when the conversation was deleted meanwhile. */
function settle(record: VoiceRecord): Promise<VoiceRecord | null> {
	const running = reading.get(record.id);
	if (running) return running;
	const run = (async () => {
		if (!record.conversationId || record.status === "done" || record.status === "lost") return record;
		let result: ReturnType<typeof readConversation>;
		try { result = readConversation(await api("GET", `/v1/convai/conversations/${encodeURIComponent(record.conversationId)}`), record.scenes); }
		catch (error) {
			// Fresh calls can take a moment to appear; old ones were deleted by retention.
			const old = Date.now() - Date.parse(record.startedAt) > 86_400_000;
			if (!(error instanceof VoiceError) || error.upstream !== 404 || !old) return voiceStore.get(record.id);
			return voiceStore.update(record.id, () => ({ status: "lost" }));
		}
		const { settled, ...content } = result;
		if (!settled) return voiceStore.get(record.id);
		return voiceStore.update(record.id, ({ shown }) => ({ ...content, ...(shown ? { boards: shown } : {}), status: "done" }));
	})().finally(() => reading.delete(record.id));
	reading.set(record.id, run);
	return run;
}
const missing = () => new VoiceError("Voice session not found.", 404);
const view = (record: VoiceRecord | null) => {
	if (!record) throw missing();
	const { version: _version, conversationId: _conversation, issuedId: _issued, plan: _plan, scenes: _scenes, shown: _shown, ...rest } = record;
	const chat = record.chatId ? getChat(record.chatId) : null;
	// `busy` makes the reader poll faster while the recap is being written.
	const recap: VoiceRecap = { ...rest, chat: chat && { id: chat.id, title: chat.title }, busy: record.status === "processing" };
	return Response.json(recap, NO_STORE);
};
export function getVoiceSession(id: string): Promise<Response> {
	return respond(async () => {
		const record = voiceStore.get(id);
		if (!record) throw missing();
		return view(await settle(record));
	});
}
/** The phone reports three facts: the call's id once connected, that it ended, and what it showed. */
export function updateVoiceSession(id: string, request: Request): Promise<Response> {
	return respond(async () => {
		if (!voiceStore.get(id)) throw missing();
		const body = await request.json().catch(() => null) as { conversationId?: unknown; ended?: unknown; boards?: unknown } | null;
		const conversationId = body?.conversationId;
		if (!body || (conversationId !== undefined && (typeof conversationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(conversationId)))) throw new VoiceError("Expected the call id.", 400);
		const shown = body.boards === undefined ? null : readShown(body.boards);
		return view(voiceStore.update(id, record => {
			if (conversationId && record.conversationId && conversationId !== record.conversationId) throw new VoiceError("This session already has a call.", 409);
			return {
				conversationId: typeof conversationId === "string" ? conversationId : record.conversationId,
				status: body.ended === true && record.status === "active" ? "processing" : record.status,
				...(shown ? { shown, ...(record.status === "done" ? { boards: shown } : {}) } : {}),
			};
		}));
	});
}

/** The phone waits 20 s for an answer; this leaves room for the rest. */
const REMOTE_DELETE_MS = 10_000;
/** Whether the copy on ElevenLabs is known to be gone. */
async function deleteRemote(record: VoiceRecord): Promise<boolean> {
	// The phone reports the call's id. Deleting by it alone could remove another
	// conversation of the same account.
	if (!record.conversationId || record.conversationId !== record.issuedId) return false;
	try {
		await api("DELETE", `/v1/convai/conversations/${encodeURIComponent(record.conversationId)}`, undefined, REMOTE_DELETE_MS);
		return true;
	} catch (error) {
		if (error instanceof VoiceError) return error.upstream === 404;
		throw error;
	}
}
/** Deletes a conversation for good: here first, then its copy on ElevenLabs.
 * Its study session and the conversations that went on from it stay. Repeating
 * it succeeds. `remote` is false when the second copy could not be confirmed gone. */
export function deleteVoiceSession(id: string): Promise<Response> {
	return respond(async () => {
		if (!voiceStore.validId(id)) throw new VoiceError("Invalid voice session.", 400);
		const record = voiceStore.get(id);
		if (!record) {
			if (voiceStore.mayExist(id)) throw new VoiceError("This conversation could not be read, so it was not deleted.", 500);
			return Response.json({ ok: true, remote: false }, NO_STORE);
		}
		if ((record.status === "active" || record.status === "processing") && Date.now() - Date.parse(record.startedAt) <= CALL_OVER_MS) throw new VoiceError("This conversation is still open or its recap is on the way. Try again when it is ready.", 409);
		if (sending.has(id)) throw new VoiceError("This conversation is being sent to its session. Try again in a moment.", 409);
		try { voiceStore.remove(id); }
		catch (error) {
			console.error("[voice] could not delete a conversation:", error);
			throw new VoiceError("The computer could not delete this conversation. Try again.", 500);
		}
		tried.delete(id);
		return Response.json({ ok: true, remote: await deleteRemote(record) }, NO_STORE);
	});
}

/** Sends the recap to its study session, or to a new one it then belongs to.
 * Repeating it only answers with that session: the recap is sent once. */
export function continueVoiceSession(id: string, runTurn: (id: string, input: ChatInput) => Promise<Response> = handleChatInput): Promise<Response> {
	return respond(async () => {
		let run = sending.get(id);
		if (!run) {
			run = send(id, runTurn).finally(() => sending.delete(id));
			sending.set(id, run);
		}
		return Response.json({ chatId: await run }, NO_STORE);
	});
}
async function send(id: string, runTurn: (id: string, input: ChatInput) => Promise<Response>): Promise<string> {
	const record = voiceStore.get(id);
	if (!record) throw missing();
	if (record.status !== "done") throw new VoiceError("This conversation has no recap yet.", 409);
	let chat = record.chatId ? getChat(record.chatId) : null;
	if (chat && record.sentAt) return chat.id;
	if (!slotsConfigured(stores.settingsStore.readSettings()?.models)) throw new VoiceError("Set up your models first: Settings → Models.", 503);
	if (!chat) {
		chat = createNativeSession(record.topic);
		const chatId = chat.id;
		// Saved before sending, so a retry after a failure reuses this session.
		voiceStore.update(id, () => ({ chatId }));
	}
	let response: Response;
	try {
		const action = prepareMobileAction(chat, { type: "text", text: voiceFollowUp(record) });
		if (action.kind !== "turn") throw new Error("Expected a turn.");
		response = await runTurn(chat.id, action.input);
	} catch (error) {
		if (error instanceof MobileInputError) throw new VoiceError(error.status === 409 ? "That session has an open question. Answer it first, then come back." : error.message, error.status);
		throw error;
	}
	if (!response.ok) {
		// A refused turn answers with JSON or with plain text.
		const text = await response.text();
		let reason: unknown = text;
		try { reason = (JSON.parse(text) as { error?: unknown }).error; } catch { /* plain text */ }
		throw new VoiceError(typeof reason === "string" && reason ? reason : "The session could not take the message.", response.status);
	}
	voiceStore.update(id, () => ({ sentAt: new Date().toISOString() }));
	return chat.id;
}
