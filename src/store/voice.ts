/** Voice sessions on disk: `<id>.json` per call under PATHS.voice. The learning
 * graph and the study metrics never read this folder. */
import fs from "node:fs";
import path from "node:path";
import { PATHS } from "../../config.ts";
import { emit } from "../core/events.ts";
import type { VoiceLanguage, VoiceRecord } from "../core/voice.ts";
import { removeLeftoverTemps, writeFileAtomicSync } from "./atomic-write.ts";

const ID = /^voice_[A-Za-z0-9]{8,64}$/;
const fileFor = (name: string) => path.join(/* turbopackIgnore: true */ PATHS.voice, `${name}.json`);
function readJson(name: string): unknown {
	try { return JSON.parse(fs.readFileSync(fileFor(name), "utf-8")); } catch { return null; }
}
function writeJson(name: string, value: unknown): void {
	fs.mkdirSync(PATHS.voice, { recursive: true });
	writeFileAtomicSync(fileFor(name), `${JSON.stringify(value, null, "\t")}\n`);
}

export interface VoiceAgentRef { agentId: string; hash: string }
/** One agent per language. The Spanish one keeps the name it had when it was the only one. */
const agentFile = (language: VoiceLanguage) => language === "es" ? "agent" : `agent-${language}`;
export const voiceStore = {
	get(id: string): VoiceRecord | null {
		if (!ID.test(id)) return null;
		const record = readJson(id) as VoiceRecord | null;
		return record?.version === 1 && record.id === id ? record : null;
	},
	/** False only when the disk says there is no such file. A folder that
	 * cannot be looked into counts as holding it. */
	mayExist(id: string): boolean {
		if (!ID.test(id)) return false;
		try { fs.statSync(fileFor(id)); return true; }
		catch (error) { return (error as NodeJS.ErrnoException).code !== "ENOENT"; }
	},
	validId: (id: string): boolean => ID.test(id),
	/** Writes a whole record. Only starting a call creates one; anything that
	 * changes a saved record goes through `update`. */
	save(record: VoiceRecord): void {
		if (!ID.test(record.id)) throw new Error("Invalid voice session id");
		writeJson(record.id, record);
		emit("voice-changed", {});
	},
	/** Changes the record as it is on disk now, or answers null when it was
	 * deleted. It never waits between reading and writing, so work that ends
	 * late cannot bring a deleted conversation back. */
	update(id: string, change: (record: VoiceRecord) => Partial<VoiceRecord>): VoiceRecord | null {
		const record = voiceStore.get(id);
		if (!record) return null;
		const next = { ...record, ...change(record) };
		voiceStore.save(next);
		return next;
	},
	/** Throws when the file is there and cannot be removed. */
	remove(id: string): void {
		if (!ID.test(id)) throw new Error("Invalid voice session id");
		fs.rmSync(fileFor(id), { force: true });
		removeLeftoverTemps(fileFor(id));
		emit("voice-changed", {});
	},
	list(): VoiceRecord[] {
		let names: string[];
		try { names = fs.readdirSync(PATHS.voice); } catch { return []; }
		return names.filter(name => name.endsWith(".json")).map(name => voiceStore.get(name.slice(0, -5)))
			.filter((record): record is VoiceRecord => record !== null)
			.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
	},
	/** Calls that never connected hold nothing. */
	prune(before: number): void {
		for (const record of voiceStore.list()) {
			if (record.conversationId || Date.parse(record.startedAt) > before) continue;
			fs.rmSync(fileFor(record.id), { force: true });
			removeLeftoverTemps(fileFor(record.id));
		}
	},
	agent(language: VoiceLanguage): VoiceAgentRef | null {
		const ref = readJson(agentFile(language)) as VoiceAgentRef | null;
		return typeof ref?.agentId === "string" && typeof ref.hash === "string" ? ref : null;
	},
	saveAgent(language: VoiceLanguage, ref: VoiceAgentRef): void { writeJson(agentFile(language), ref); },
};
