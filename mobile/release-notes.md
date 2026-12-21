The LearnHarness mobile companion for Android, iPhone and iPad, with the desktop apps it pairs with. **This is an unofficial build from a personal fork.** It is not made or supported by the LearnHarness maintainers.

You need a desktop app and the phone app: your sessions live on the computer, and the phone connects to it. The official LearnHarness app cannot pair with the phone yet.

## Install

Follow the [install guide](https://github.com/Rotvie/learnharness/blob/ricardo/main/docs/mobile/install.md). Download the desktop app and the Android app below. The iPhone and iPad app has no download: the guide explains how to build it with a Mac and Xcode.

## Good to know

- The desktop app is called **LearnHarness Mobile Beta** and keeps its own data, so it can sit beside the official app without touching your sessions. It also starts without them.
- Nothing updates itself. New versions are posted on the releases page. You can install them over the old ones.
- Keep the computer awake and the app running while you use the phone.

## Please test

The Android app has run only on an Android 17 emulator, never on a physical phone. Most useful to check:

- Scanning the pairing code with a real camera
- Dictation with real speech
- Real Wi-Fi and Tailscale connections
- Older Android versions, and different screen and text sizes
- The Ubuntu app on a real desktop: so far only automated tests have run it

Report problems in [Issues](https://github.com/Rotvie/learnharness/issues), with your phone model, Android version and a screenshot. Issues are public, so leave out pairing codes, keys and private sessions.

Known limits: no Windows or Intel Mac desktop build, no iPhone download, and pasting images into a text field works only on iOS.

Checksums are in `SHA256SUMS.txt`. Source: this tag, under AGPL-3.0.
