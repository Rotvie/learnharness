The LearnHarness mobile companion for Android, with the desktop apps it pairs with. **This is an unofficial build from a personal fork.** It is not made or supported by the LearnHarness maintainers.

You need a desktop app and the phone app: your sessions live on the computer, and the phone connects to it. The official LearnHarness app cannot pair with the phone yet.

## 1. Install the desktop app

**Mac (Apple Silicon)**

1. Download the `.dmg`, open it and drag the app to Applications.
2. Open the app. macOS will block it, because it is not notarized by Apple. Go to **System Settings → Privacy & Security**, choose **Open Anyway**, then open it again.

**Ubuntu 24.04 (x64)**

1. Download the `.deb`.
2. In a terminal, in the download folder, run `sudo apt install ./LearnHarness-Mobile-Beta-*.deb`.
3. Open **LearnHarness Mobile Beta** from the app menu.
4. If you use the `ufw` firewall, allow the port shown in **Settings → Mobile**.

**Then, on either one**

1. Set up an AI model in Settings, using your own provider account or key.
2. Open **Settings → Mobile**, enable it and choose your Wi-Fi or Tailscale address.

## 2. Install the phone app

1. On an Android 7.0 or newer ARM phone, download the `.apk` and open it. Android will ask you to allow installs from your browser.
2. On the computer, choose **Connect a device**. In the phone's Settings, scan the code.

Only want a look? The phone app has **Settings → Explore example sessions**, which needs no computer.

## Good to know

- The desktop app is called **LearnHarness Mobile Beta** and keeps its own data, so it can sit beside the official app without touching your sessions. It also starts without them.
- Nothing updates itself. New versions are posted on the releases page. You can install them over the old ones.
- Keep the computer awake and the app running while you use the phone.

## Please test

The phone app has run only on an Android 17 emulator, never on a physical phone. Most useful to check:

- Scanning the pairing code with a real camera
- Dictation with real speech
- Real Wi-Fi and Tailscale connections
- Older Android versions, and different screen and text sizes
- The Ubuntu app on a real desktop: so far only automated tests have run it

Report problems in [Issues](https://github.com/Rotvie/learnharness/issues), with your phone model, Android version and a screenshot. Issues are public, so leave out pairing codes, keys and private sessions.

Known limits: no Windows or Intel Mac desktop build, no iPhone download, and pasting images into a text field works only on iOS.

Checksums are in `SHA256SUMS.txt`. Source: this tag, under AGPL-3.0.
