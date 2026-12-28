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
	save(record: VoiceRecord): void {
		if (!ID.test(record.id)) throw new Error("Invalid voice session id");
		writeJson(record.id, record);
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
