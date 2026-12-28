"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceSummary } from "@/src/core";
import { useServerEvent, useServerResync } from "@/components/server-events";

/** A spoken conversation as a row of the session list. */
export interface VoiceEntry {
	kind: "voice";
	id: string;
	title: string;
	updatedAt: string;
	status: VoiceSummary["status"];
	seconds: number;
}
export const voiceEntry = ({ id, topic, startedAt, status, seconds }: VoiceSummary): VoiceEntry =>
	({ kind: "voice", id, title: topic, updatedAt: startedAt, status, seconds });

export const voiceLength = (seconds: number) => seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
export function voiceMeta({ status, seconds }: Pick<VoiceEntry, "status" | "seconds">): string {
	if (status === "active") return "On the phone";
	if (status === "processing") return "Preparing recap";
	return status === "lost" ? "Not available" : voiceLength(seconds);
}

/** Live list, read while the sidebar is open. A failed read keeps the last one. */
export function useVoiceEntries(enabled: boolean): VoiceEntry[] {
	const [entries, setEntries] = useState<VoiceEntry[]>([]);
	const latest = useRef(0);
	const refresh = useCallback(async () => {
		if (!enabled) return;
		const read = ++latest.current;
		try {
			const res = await fetch("/api/voice", { cache: "no-store" });
			if (!res.ok) return;
			const { sessions } = (await res.json()) as { sessions: VoiceSummary[] };
			if (read === latest.current) setEntries(sessions.map(voiceEntry));
		} catch { /* the next event or resync reads again */ }
	}, [enabled]);
	useServerEvent("voice-changed", () => void refresh());
	useServerResync(() => void refresh());
	useEffect(() => {
		void refresh();
		return () => { latest.current++; };
	}, [refresh]);
	return entries;
}
