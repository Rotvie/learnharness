"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { VoiceRecap } from "@/src/core";
import { HostMarkdown } from "@/components/host-markdown";
import { TopBarRecordingSign } from "@/components/recording-sign";
import { useServerEvent, useServerResync } from "@/components/server-events";
import { TopBar } from "@/components/top-bar";
import { Button } from "@/components/ui/button";
import { voiceLength } from "@/components/voice-entries";

/** ElevenLabs needs a moment to write the recap after a call. */
const RECAP_POLL_MS = 5000;

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="mt-9">
			<h2 className="mb-2 font-ui text-xs uppercase tracking-wider text-muted-foreground">{title}</h2>
			{children}
		</section>
	);
}
function Points({ title, items, empty }: { title: string; items: string[]; empty: string }) {
	return (
		<Section title={title}>
			{items.length ? <ul className="list-disc space-y-1.5 pl-5">{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
				: <p className="text-muted-foreground">{empty}</p>}
		</Section>
	);
}

/** The recap itself, without data loading: what was explained, what is still
 * open, the boards and every turn. */
export function VoiceRecapView({ recap, sending = false, error, onContinue }: {
	recap: VoiceRecap;
	sending?: boolean;
	error?: string | null;
	onContinue: () => void;
}) {
	const { chat, status } = recap;
	const sent = Boolean(chat && recap.sentAt);
	return (
		<article data-testid="voice-recap" className="mx-auto w-full max-w-(--lh-transcript-max) px-6 pt-8 pb-16 font-prose text-(length:--lh-prose-size) select-text">
			<p className="font-ui text-xs text-muted-foreground">
				{new Date(recap.startedAt).toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" })}
				{recap.seconds > 0 && ` · ${voiceLength(recap.seconds)}`}
				{chat && <> · <Link href={`/chat/${chat.id}`} className="underline underline-offset-4 hover:text-foreground">{chat.title}</Link></>}
			</p>
			{status === "active" && <p role="status" className="mt-8 text-muted-foreground">This conversation is still open on your phone.</p>}
			{status === "processing" && <p role="status" className="mt-8 text-muted-foreground">Preparing your recap…</p>}
			{status === "lost" && <p role="status" className="mt-8 text-muted-foreground">This conversation is no longer available on ElevenLabs.</p>}
			{status === "done" && <>
				<Points title="You explained" items={recap.understood} empty="Nothing explained in your own words yet." />
				<Points title="Still open" items={recap.unclear} empty="Nothing left open from this conversation." />
				<div className="mt-7">
					{sent
						? <Button asChild variant="outline"><Link href={`/chat/${chat!.id}`}>Open session</Link></Button>
						: <Button data-testid="voice-continue" disabled={sending} onClick={onContinue}>{sending ? "Sending…" : "Continue by text"}</Button>}
					{!sent && <p className="mt-2 font-ui text-xs text-muted-foreground">{chat ? "Sends these points to the teacher in its session, as your message." : "Sends these points to the teacher in a new session, as your message."} To go on by voice, open this conversation on your phone.</p>}
				</div>
				{recap.boards.length > 0 && (
					<Section title="On screen">
						<div className="space-y-3">
							{recap.boards.map((board, index) => (
								<figure key={index} className="overflow-x-auto rounded-lg border bg-card px-5 py-4">
									{board.title && <figcaption className="mb-2 font-ui text-xs text-muted-foreground">{board.title}</figcaption>}
									{board.markdown && <HostMarkdown text={board.markdown} />}
									{board.visual && <p className="font-ui text-xs text-muted-foreground">Open this conversation on your phone to see the drawing.</p>}
								</figure>
							))}
						</div>
					</Section>
				)}
				{recap.turns.length > 0 && (
					<details className="mt-9">
						<summary className="cursor-pointer font-ui text-sm text-muted-foreground hover:text-foreground">Read the conversation</summary>
						{recap.turns.map((turn, index) => (
							<div key={index} className="mt-5">
								<p className="font-ui text-xs text-muted-foreground">{turn.role === "tutor" ? "Tutor" : "You"}</p>
								<p className="whitespace-pre-wrap">{turn.text}</p>
							</div>
						))}
					</details>
				)}
			</>}
			{error && <p role="alert" className="mt-4 font-ui text-sm text-destructive">{error}</p>}
		</article>
	);
}

export function VoiceRecapScreen({ id }: { id: string }) {
	const router = useRouter();
	const path = `/api/voice/${encodeURIComponent(id)}`;
	const [recap, setRecap] = useState<VoiceRecap | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [sendError, setSendError] = useState<string | null>(null);
	const [sending, setSending] = useState(false);
	const latest = useRef(0);
	const refresh = useCallback(async () => {
		const read = ++latest.current;
		try {
			const res = await fetch(path, { cache: "no-store" });
			const body = await res.json() as VoiceRecap & { error?: string };
			if (read !== latest.current) return;
			// Deleted here or on the phone: its content must not stay on screen.
			if (res.status === 404) setRecap(null);
			if (!res.ok) { setLoadError(body.error ?? "Could not load this conversation."); return; }
			setRecap(body);
			setLoadError(null);
		} catch {
			if (read === latest.current) setLoadError("Could not load this conversation.");
		}
	}, [path]);
	useServerEvent("voice-changed", () => void refresh());
	useServerEvent("chats-changed", () => void refresh());
	useServerResync(() => void refresh());
	useEffect(() => {
		void refresh();
		return () => { latest.current++; };
	}, [refresh]);
	const busy = recap?.busy ?? false;
	useEffect(() => {
		if (!busy) return;
		const timer = setInterval(() => void refresh(), RECAP_POLL_MS);
		return () => clearInterval(timer);
	}, [busy, refresh]);

	const onContinue = async () => {
		setSending(true);
		setSendError(null);
		try {
			const res = await fetch(`${path}/continue`, { method: "POST" });
			const body = await res.json() as { chatId?: string; error?: string };
			if (!res.ok || !body.chatId) throw new Error(body.error);
			router.push(`/chat/${body.chatId}`);
		} catch (error) {
			setSendError(error instanceof Error && error.message ? error.message : "Could not send. Try again.");
			setSending(false);
		}
	};
	return (
		<div data-page-frame="" className="flex h-dvh min-w-0">
			<div data-lh-panel="main" className="relative flex min-w-0 flex-1 flex-col">
				<TopBar>
					<h1 className="min-w-0 truncate font-title text-3xl tracking-tight">{recap?.topic ?? "Voice"}</h1>
					<div className="min-w-4 flex-1" aria-hidden="true" />
					<TopBarRecordingSign />
				</TopBar>
				<div className="min-h-0 flex-1 overflow-y-auto">
					{recap ? <VoiceRecapView recap={recap} sending={sending} error={sendError ?? loadError} onContinue={() => void onContinue()} />
						: <p role={loadError ? "alert" : "status"} className="px-6 py-8 text-sm text-muted-foreground">{loadError ?? "Loading…"}</p>}
				</div>
			</div>
		</div>
	);
}
