/**
 * Start a packaged tester app with an empty profile, pair the phone's own
 * transport with it and create a session. Needs no model or keys.
 *
 * npx tsx scripts/smoke-mobile-beta.ts <app executable> <standalone server.js>
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parsePairingLink } from "../mobile/src/lib/pairing.ts";
import { MobileTransport } from "../mobile/src/lib/transport.ts";

const { WebSocket: NodeWebSocket } = createRequire(import.meta.url)("ws");
const [executable, server] = process.argv.slice(2);
assert(executable && server, "usage: smoke-mobile-beta.ts <executable> <server.js>");

const PORT = 9411;
const NAME = "LearnHarness Mobile Beta";
const home = mkdtempSync(join(tmpdir(), "lh-mobile-beta-"));
// Linux takes its profile from XDG_CONFIG_HOME, so the app's own folder choice
// is tested there. macOS ignores the environment and needs the test override.
const isolation = process.platform === "linux"
	? { XDG_CONFIG_HOME: home }
	: { LH_TEST_PROFILE: join(home, "profile"), LH_TEST_SERVER_ENTRY: resolve(server) };
const app = spawn(executable, [`--remote-debugging-port=${PORT}`], { env: { ...process.env, ...isolation }, stdio: "inherit" });

/** Run an expression in the app's window, where the desktop bridge lives. */
async function evaluate<T>(expression: string): Promise<T> {
	const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json() as { type: string; url: string; webSocketDebuggerUrl: string }[];
	const page = pages.find((p) => p.type === "page" && p.url.startsWith("http://127.0.0.1"));
	if (!page) throw new Error("app window not ready");
	const socket = new WebSocket(page.webSocketDebuggerUrl);
	try {
		await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
		const reply = new Promise<MessageEvent>((done) => { socket.onmessage = done; });
		socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
		const { result } = JSON.parse(String((await reply).data));
		if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "evaluation failed");
		return result.result.value;
	} finally {
		socket.close();
	}
}

let client: MobileTransport | undefined;
try {
	let link: string | undefined;
	for (let attempt = 0; !link; attempt++) {
		if (app.exitCode !== null) throw new Error(`app exited with ${app.exitCode}`);
		try {
			link = await evaluate<string>("window.lh.mobile.createPairing().then((offer) => offer.url)");
		} catch (error) {
			if (attempt >= 45) throw error;
			await sleep(2000);
		}
	}
	if (process.platform === "linux") {
		assert(existsSync(join(home, NAME)), "the tester app must use its own data folder");
		assert(!existsSync(join(home, "LearnHarness")), "the tester app must not use the official data folder");
	}
	client = new MobileTransport(
		(length) => new Uint8Array(randomBytes(length)),
		(url) => new NodeWebSocket(url, { origin: "learnharness://mobile" }) as WebSocket,
	);
	await client.connect(parsePairingLink(link));
	await client.request("POST", "/api/mobile/chats", { title: "Release smoke", kind: "teach" });
	const { chats } = await client.request<{ chats: { title: string }[] }>("GET", "/api/mobile/chats");
	assert.deepEqual(chats.map((chat) => chat.title), ["Release smoke"]);
	console.log("paired and created a session");
} finally {
	client?.disconnect();
	if (app.exitCode === null) {
		const exited = new Promise((done) => app.once("exit", done));
		app.kill();
		await Promise.race([exited, sleep(10_000).then(() => app.kill("SIGKILL"))]);
	}
	rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(0);
