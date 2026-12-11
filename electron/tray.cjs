/**
 * Background mode: closing the window hides it instead of destroying it,
 * and a tray (menu bar) icon brings it back. The Next server child, agent
 * runs, subscription leases and mobile sharing keep running meanwhile —
 * none of them live in the renderer. Only an explicit quit (tray Quit,
 * ⌘Q, app menu, update install, OS logout) ends the process.
 *
 * The owner marks quitting from its before-quit handler, and before
 * quitAndInstall, which closes the windows before before-quit fires.
 *
 * macOS: the Dock icon is hidden while no window is visible, so the app
 * lives in the menu bar alone, and returns when the window is shown.
 */

const path = require("node:path");

function trayIcon(nativeImage, platform) {
	// macOS wants a template image (alpha only, tinted by the menu bar);
	// "Template" in the name plus the @2x sibling is all Electron needs.
	const file = platform === "darwin" ? "trayTemplate.png" : "tray.png";
	const image = nativeImage.createFromPath(path.join(__dirname, "assets", file));
	if (platform === "darwin") image.setTemplateImage(true);
	return image;
}

/**
 * @param {object} deps
 * @param {typeof import("electron").app} deps.app
 * @param {typeof import("electron").Tray} deps.Tray
 * @param {typeof import("electron").Menu} deps.Menu
 * @param {typeof import("electron").nativeImage} deps.nativeImage
 * @param {() => import("electron").BrowserWindow | undefined} deps.getWindow
 *   the app window, created again if none exists
 * @param {string} deps.productName
 */
function createBackgroundMode({ app, Tray, Menu, nativeImage, getWindow, productName, platform = process.platform }) {
	let quitting = false;
	let tray = null;

	function show() {
		const win = getWindow();
		if (!win) return;
		if (platform === "darwin") void app.dock?.show();
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
	}

	function hide(win) {
		win.hide();
		if (platform === "darwin") app.dock?.hide();
	}

	/** Intercept a window's close so it hides unless the app is quitting. */
	function attach(win) {
		win.on("close", (event) => {
			if (quitting || !tray) return;
			event.preventDefault();
			hide(win);
		});
		// Windows logoff/shutdown arrives per window, not as before-quit.
		win.on("session-end", () => { quitting = true; });
	}

	function install() {
		if (tray) return tray;
		tray = new Tray(trayIcon(nativeImage, platform));
		tray.setToolTip(productName);
		tray.setContextMenu(Menu.buildFromTemplate([
			{ label: `Show ${productName}`, click: show },
			{ type: "separator" },
			{ label: `Quit ${productName}`, click: () => app.quit() },
		]));
		// macOS opens the menu on click; Windows and Linux expect a click
		// to bring the window back.
		if (platform !== "darwin") tray.on("click", show);
		return tray;
	}

	return {
		install,
		attach,
		show,
		markQuitting: () => { quitting = true; },
		isQuitting: () => quitting,
	};
}

module.exports = { createBackgroundMode };
