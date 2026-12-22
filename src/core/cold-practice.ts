import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const finding = Type.Union([
	Type.Literal("shown"), Type.Literal("partial"), Type.Literal("missed"), Type.Literal("notObserved"),
]);

export const coldReviewSchema = Type.Object({
	version: Type.Literal(1),
	primaryTarget: Type.Optional(Type.String({ minLength: 1, maxLength: 256, pattern: "\\S" })),
	firstAnswer: Type.Union([
		Type.Literal("independent"), Type.Literal("assisted"), Type.Literal("incomplete"), Type.Literal("unknown"),
	]),
	application: finding,
	reconstruction: finding,
	assumptions: finding,
	firstBreak: Type.Optional(Type.String({ minLength: 1, maxLength: 500, pattern: "\\S" })),
}, { additionalProperties: false, description: "Only for cold practice. Judge the first complete answer and the defense separately. Use one observed target ID from the active problem or omit primaryTarget." });

export type ColdReviewV1 = Static<typeof coldReviewSchema>;

/** Some providers fill omitted optional keys with null. Keep unknown keys
 * intact so the closed schema still rejects them. */
export function normalizeColdReview(value: unknown): unknown {
	if (!value || typeof value !== "object" || Array.isArray(value)) return value;
	const fields = value as Record<string, unknown>;
	if (fields.firstBreak !== null && fields.primaryTarget !== null) return value;
	const copy = { ...fields };
	if (copy.firstBreak === null) delete copy.firstBreak;
	if (copy.primaryTarget === null) delete copy.primaryTarget;
	return copy;
}

/** Saved arguments are untrusted, even if a past tool accepted them. */
export function readColdReview(value: unknown, targets: unknown): ColdReviewV1 | undefined {
	value = normalizeColdReview(value);
	if (!Value.Check(coldReviewSchema, value)) return;
	if (value.primaryTarget !== undefined && (!Array.isArray(targets) || !targets.includes(value.primaryTarget))) return;
	return value;
}

export interface ColdObservation {
	target: string;
	at: number;
	/** Exposure never earns credit, including a mention in an earlier lesson. */
	result: "exposure" | "repair" | "independent";
	problem?: string;
}

const DAY = 86_400_000;

/** Calendar months, clamped to the last day (e.g. Jan 31 → Feb 28). */
function nextReview(at: number, successes: number): number {
	if (successes === 1) return at + 7 * DAY;
	const date = new Date(at);
	const day = date.getUTCDate();
	date.setUTCMonth(date.getUTCMonth() + (successes === 2 ? 1 : successes === 3 ? 4 : 12), 1);
	const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
	return date.setUTCDate(Math.min(day, last.getUTCDate()));
}

export interface ColdSelection {
	target: string;
	reason: "repair" | "unassessed" | "due";
	lastSeen: number;
	dueAt: number;
}

/** Rebuild from observations rather than persisting a second mastery ledger. */
export function selectColdTarget(history: readonly ColdObservation[], candidates: readonly string[], now: number): ColdSelection | undefined {
	const eligible = new Set(candidates);
	const states = new Map<string, { lastSeen: number; dueAt: number; reason: ColdSelection["reason"]; solved: Set<string> }>();
	let previous: string | undefined;
	let repeated: string | undefined;
	for (const event of history.slice().sort((a, b) => a.at - b.at)) {
		if (!eligible.has(event.target) || !Number.isFinite(event.at) || event.at > now) continue;
		const state = states.get(event.target) ?? {
			lastSeen: event.at, dueAt: event.at + DAY, reason: "unassessed", solved: new Set<string>(),
		};
		states.set(event.target, state);
		state.lastSeen = event.at;
		if (event.result === "exposure") continue;
		repeated = previous === event.target ? event.target : undefined;
		previous = event.target;
		if (event.result === "repair") {
			state.solved.clear();
			state.reason = "repair";
			state.dueAt = event.at + DAY;
		} else if (event.problem && !state.solved.has(event.problem) && (state.reason !== "due" || event.at >= state.dueAt)) {
			state.solved.add(event.problem);
			state.reason = "due";
			state.dueAt = nextReview(event.at, state.solved.size);
		}
	}
	const priority = { repair: 0, unassessed: 1, due: 2 };
	const ready: ColdSelection[] = [];
	for (const [target, { lastSeen, dueAt, reason }] of states) {
		if (now >= Math.max(dueAt, lastSeen + DAY)) ready.push({ target, lastSeen, dueAt, reason });
	}
	return ready.sort((a, b) => Number(a.target === repeated) - Number(b.target === repeated)
		|| priority[a.reason] - priority[b.reason] || a.dueAt - b.dueAt || a.target.localeCompare(b.target))[0];
}

/** A request must start with an explicit command. Never scan quotes, pasted
 * notes, tool results or the transcript looking for activation keywords. */
export function coldSubject(text: string): string | undefined {
	const request = text.trim().replace(/[.!?]+$/, "");
	const match = /^(?:(?:quiero|dame|ponme|hagamos)\s+)?(?:un\s+)?(?:problema (?:de práctica )?en frío|práctica en frío|repaso en frío)(?: (?:de|sobre) (.+))?$/iu.exec(request)
		?? /^(?:(?:give me|i want|let's do)\s+)?(?:(?:a|one)\s+)?cold (?:practice|problem|review)(?: (?:in|on|of) (.+))?$/iu.exec(request);
	return match ? (match[1] ?? "").trim() : undefined;
}
