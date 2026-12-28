"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatListItem } from "@/src/core";
import { useServerEvent, useServerResync } from "@/components/server-events";
import { timeAgo } from "@/components/sidebar";

/** The session Home offers to resume: the most recently updated one whose
 * question or problem waits for the learner. A session at work (a turn or a
 * compaction in flight) has nothing to answer yet. Pure. */
export function continueTarget(chats: readonly ChatListItem[]): ChatListItem | null {
	let best: ChatListItem | null = null;
	for (const chat of chats) {
		if (chat.busy || chat.compacting || !(chat.pendingQuestion || chat.pendingProblem)) continue;
		if (!best || Date.parse(chat.updatedAt) > Date.parse(best.updatedAt)) best = chat;
	}
	return best;
}

/** Live target for Home. Same feed as the sidebar's list: the same events,
 * the same 250ms trailing debounce, an immediate read on resync. */
export function useContinueTarget(): ChatListItem | null {
	const [target, setTarget] = useState<ChatListItem | null>(null);
	const latestRead = useRef(0);
	const refresh = useCallback(async () => {
		const read = ++latestRead.current;
		try {
			const res = await fetch("/api/chats", { cache: "no-store" });
			if (!res.ok) return;
			const { chats } = (await res.json()) as { chats: ChatListItem[] };
			if (read === latestRead.current) setTarget(continueTarget(chats));
		} catch {
			// A transient failure keeps the last target.
		}
	}, []);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const schedule = () => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => void refresh(), 250);
	};
	useServerEvent("chats-changed", schedule);
	useServerEvent("turn-started", schedule);
	useServerEvent("turn-settled", schedule);
	useServerEvent("compaction-changed", schedule);
	useServerResync(() => void refresh());
	useEffect(() => {
		void refresh();
		return () => {
			clearTimeout(timer.current);
			latestRead.current++;
		};
	}, [refresh]);
	return target;
}

/** One tap back to the waiting question. The age sits inside the button: on
 * Home the row floats over the graph, where loose text cannot be read. */
export function ContinueSession({ chat, onOpen }: { chat: ChatListItem; onOpen: () => void }) {
	return (
		<button
			type="button"
			data-testid="continue-session"
			onClick={onOpen}
			className="lh-press flex h-9 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-3.5 font-ui text-sm font-medium text-primary-foreground hover:opacity-90"
		>
			<span className="truncate">Continue {chat.title || "your session"}</span>
			<span className="shrink-0 text-xs font-normal">{timeAgo(chat.updatedAt)}</span>
		</button>
	);
}
