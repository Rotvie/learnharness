import React, { act } from "react";
import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { createRoot } from "react-dom/client";
import { appearanceVars, AppearanceProvider, resolveAppearance, staleVarNames, useAppearance } from "../components/settings/appearance.tsx";
import { resolveTheme } from "../src/core/index.ts";

(globalThis as Record<string, unknown>).React = React;
const LOOK = ["--lh-font-ui", "--lh-label-case", "--lh-title-weight", "--tracking-wide", "--tracking-wider", "--tracking-widest"];

describe("the lab look on a live page", () => {
	it("switching away lists every look variable as stale", () => {
		const vars = (theme: string) => appearanceVars(resolveAppearance({ theme }), resolveTheme(theme));
		const stale = staleVarNames(Object.keys(vars("lab-light")), vars("default"));
		assert.deepEqual([...stale].sort(), [...LOOK].sort());
	});

	it("Lab → Default → Lab sets, clears and sets the variables on <html>", async (t) => {
		const dom = parseHTML("<html><body><div id='root'></div></body></html>");
		const globals: Record<string, unknown> = { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
		const before = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
		for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
		t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 500 }));
		let apply!: ReturnType<typeof useAppearance>["onAppearanceChange"];
		const Probe = () => { apply = useAppearance().onAppearanceChange; return null; };
		const root = createRoot(dom.document.querySelector("#root")!);
		const style = dom.document.documentElement.style;
		const read = () => LOOK.map((name) => style.getPropertyValue(name) || "");
		try {
			await act(async () => root.render(
				<AppearanceProvider initialAppearance={{ theme: "lab-light" }} initialTheme={resolveTheme("lab-light")}><Probe /></AppearanceProvider>,
			));
			const lab = read();
			assert.ok(lab.every(Boolean));
			assert.equal(style.getPropertyValue("--primary"), "#1257ad");
			await act(async () => apply({ theme: "default" }));
			assert.deepEqual(read(), LOOK.map(() => ""));
			assert.equal(style.getPropertyValue("--primary"), "#e6e6e6");
			await act(async () => apply({ theme: "lab-light" }));
			assert.deepEqual(read(), lab);
		} finally {
			await act(async () => root.unmount());
			for (const [key, descriptor] of before) {
				if (descriptor) Object.defineProperty(globalThis, key, descriptor);
				else delete (globalThis as Record<string, unknown>)[key];
			}
		}
	});

	it("the stylesheet falls back to today's chrome", () => {
		const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
		assert.match(css, /text-transform: var\(--lh-label-case, uppercase\)/);
		assert.match(css, /--font-ui: var\(--lh-font-ui, var\(--font-jetbrains\)\)/);
		assert.match(css, /font-weight: var\(--lh-title-weight, 900\)/);
	});
});
