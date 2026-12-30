# LearnHarness for iPhone and Android

A native Expo companion for the LearnHarness app running on your computer. One
session list, teaching and practice, and no tab bar. It uses the desktop's models,
provider credentials and saved sessions. iOS is supported; Android is experimental.

To install the app on your own phone, see the
[install guide](../docs/mobile/install.md). This page is for development.

Its look is the desktop's **Lab Dark** theme: colors, type and spacing live in
`src/theme.ts` and follow `src/core/themes.ts`.

## Development

Use Node 22.13 or newer and Xcode with an iOS simulator installed.

```sh
cd mobile
npm ci
npm run ios
```

This creates a native development build. Expo Go does not contain the speech
recognition module, so it cannot run this app. After the first native build,
`npm start` starts Metro; reopen the installed development app to connect to it.
For a specific simulator, use `npm run ios -- --device <simulator-UDID>`.

```sh
npm run typecheck
npm test
npm run lint
```

### Android (experimental)

Install Android Studio with an SDK and an emulator, or connect a device with USB
debugging, then run `npm run android`.

The Release build was checked on an API 37 emulator: pairing from a link, reconnect,
sending, quiz answers with photos, drafts and formulas. Recognized speech, scanning
a real QR code and a physical phone's network are not yet checked. Pasting images
into a text field is iOS only; use the camera and library buttons.

Android blocks unencrypted sockets by default, so
`plugins/with-cleartext-traffic.js` allows them: the desktop listens on `ws://`
and the payloads are encrypted by the pairing protocol below.

### Releasing

Phone and desktop apps are released together: the Android APK, and the Mac and
Ubuntu desktop apps that can pair with it. The official desktop app cannot.
`.github/workflows/mobile-release.yml` builds the APK and the Ubuntu app. The Mac
app is built locally, because GitHub never had a free Mac for this repository.

Pull requests only run the tests; nothing is compiled there. Before tagging, start
**Mobile release** by hand from the Actions tab: it builds and tests the same
packages without signing or publishing.

1. In a pull request, raise `android.versionCode` in `app.json` by one, and
   `version` when the app's version changes. Android refuses to update to an equal
   or lower code. Update `release-notes.md`, and
   the tag in the `git clone` command of `docs/mobile/install.md`.
2. After merging, tag that commit of `ricardo/main` and push the tag:
   `mobile-v<version>-beta.<n>`. Never use `v…`, which is the desktop's own tag.
3. The workflow builds the APK and the Ubuntu app, and pairs that app with the
   phone's connection code. It then waits for approval of the `android-release`
   environment before it signs the APK.
4. Run `npm run desktop:beta` on a clean checkout of the tag, then add to the draft
   the `.dmg` and a `SHA256SUMS.txt` that covers every file.
5. Review the draft release and publish it as a **pre-release**. Never mark it as
   latest, because desktop updates read the latest release.

To sign by hand, use `scripts/sign-android.sh`.

Keep the keystore and its password backed up outside GitHub, which never shows a
secret again. Without them, installed apps cannot be updated; everyone has to
uninstall and pair again.

## Pairing

1. Keep LearnHarness desktop open and awake. Open **Settings → Mobile**, enable
   mobile access, and choose the local Wi-Fi or Tailscale address.
2. Put the phone on the same Wi-Fi, or connect both devices to Tailscale.
3. Open mobile Settings, scan the desktop QR code, review the computer name and
   address, and connect. A pasted pairing link works too.

No LearnHarness account or relay service is involved. Pairing pins the desktop's
public key; all WebSocket messages are encrypted using NaCl with fresh session
keys derived by HKDF-SHA256. Single-use QR tickets expire. The resulting device
credential is held in iOS Keychain, or encrypted with Android Keystore, through
Expo SecureStore; API/OAuth credentials never leave the computer. The desktop can revoke access. See the repository's
`docs/mobile-api.md` and `electron/mobile/protocol.cjs` for the wire contract.

The app reconnects on foreground and retries an offline computer. It saves unsent
composer text locally and does not automatically replay writes after a network
failure. If a send times out, refresh the session before sending again.

## What works in this first version

- Search and filter teaching, practice and voice sessions in one list, start a new
  one, and read replies. **Continue** reopens the latest session waiting for you.
- Delete a voice conversation: hold it in the list, or open it and tap the bin.
- On an iPad at least 1000 points wide, the list stays beside the open session.
- Answer native single/multiple choice, preference and free-recall questions,
  including reasoning and “I don't know”; an option needs a confidence, and none is
  preset. An unsent answer and its photos stay on the phone until sent.
- **Write to the tutor** from an open question: sending skips it, without marking it
  wrong.
- Work through practice
  problems, skip, continue, retry, stop, and request the next problem.
- Attach up to three photos, from the camera or library,
  or pasted into the text field, to a message, an answer or
  practice reasoning. They are compressed on the phone, need an image-capable
  model, and the buttons appear only when the paired desktop supports them.
- Native iOS dictation into editable text. Speech availability and permissions
  depend on iOS; a simulator cannot verify physical microphone recognition.

Replies refresh as completed turns; token streaming is not part of this version.
Custom desktop plugin editors and interactive artifacts remain desktop features. The app identifies unsupported interactive items
and directs the learner to the computer. Markdown prose, lists and code are
native views; the app is not a WebView shell.

Camera QR scanning and real Tailscale routing need a physical iPhone check. A
simulator can pair using a pasted link or a `learnharness://pair?code=…` deep link.
Never commit generated pairing links, device tokens, or simulator credentials.

The repository's root license applies to this companion. The original Expo
scaffold notice is retained separately in `LICENSE.expo-template`. The fonts, Chivo
and JetBrains Mono, come from `@expo-google-fonts` with their OFL notices.

## Offline example sessions

Open **Settings → Explore example sessions** to try five curated conversations using
these same native screens: a lesson, a quiz with prepared right/wrong feedback,
a practice problem with a worked reveal, free recall, and an interactive-artifact card.
The persistent banner labels this as a scripted preview; no AI model is called.
Free recall and practice compare with a prepared answer rather than pretend to grade
arbitrary input. Open-ended chat and new live sessions are unavailable in this mode.

Examples and their actions live only in memory. Their draft scope is separate and
is not written to storage. Entering demo mode disconnects the transport but preserves
the saved computer; leaving reconnects it. Requests from stale screens are invalidated,
and example routes cannot be forwarded to the live computer. Reset examples in demo
Settings to replay them. Restarting the app returns to the normal live connection.

Generated interactive demos and visual artifacts still run on the **desktop**.
The pendulum example is a labeled artifact card showing that current boundary, not
a mobile WebGL implementation. Responsive web and mobile artifact rendering remain
future work.
