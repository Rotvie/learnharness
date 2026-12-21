# Install LearnHarness with the phone app

These are unofficial builds from a personal fork. They are not made or supported
by the LearnHarness maintainers. The iPhone app started as
[rauldoesnothing's proposal](https://github.com/amosblomqvist/learnharness/pull/1181).

You need two apps: LearnHarness on a computer, which runs the models and keeps
your sessions, and the phone app that connects to it. **The official desktop app
cannot pair with the phone**, so install the desktop app from this page.

| Device | How to install | Status |
|---|---|---|
| Mac (Apple Silicon) | [Download the `.dmg`](#1-install-the-desktop-app) | Beta |
| Ubuntu 24.04 (x64) | [Download the `.deb`](#1-install-the-desktop-app) | Beta, tested only by automated checks |
| iPhone and iPad (iOS 16.4+) | [Build it with a Mac and Xcode](#iphone-and-ipad) | Used on an iPhone and an iPad Pro; no download |
| Android 7.0+ (ARM) | [Download the `.apk`](#android) | Experimental, tested only on an emulator |

There is no desktop build for Windows or Intel Macs.

## 1. Install the desktop app

Download it from the newest **Mobile** release on the
[releases page](https://github.com/Rotvie/learnharness/releases). It is called
**LearnHarness Mobile Beta** and keeps its own data, so it can sit beside the
official app. Your sessions from the official app do not appear in it.

**Mac (Apple Silicon)**

1. Open the `.dmg` and drag the app to Applications.
2. Open the app. macOS will block it, because it is not notarized by Apple. Go to
   **System Settings → Privacy & Security**, choose **Open Anyway**, then open it
   again.

**Ubuntu 24.04 (x64)**

1. In a terminal, in the download folder, run
   `sudo apt install ./LearnHarness-Mobile-Beta-*.deb`.
2. Open **LearnHarness Mobile Beta** from the app menu.
3. If you use the `ufw` firewall, allow LearnHarness's port. The phone shows it
   after the computer's address when you scan the pairing code, as in
   `192.168.1.20:49152`. For that example, run `sudo ufw allow 49152/tcp`.

On either one, set up an AI model in Settings with your own provider account or key.

## 2. Install the phone app

### iPhone and iPad

There is no App Store, TestFlight or `.ipa` download. You build the app yourself
and Xcode installs it on your device. You need:

- A Mac with [Xcode](https://developer.apple.com/xcode/) 26.4 or newer, opened once
  so it can finish installing.
- [Node.js](https://nodejs.org/) 22 LTS (22.13 or newer) or 24 LTS (24.3 or newer), and
  [CocoaPods](https://cocoapods.org/) (`brew install cocoapods`).
- An Apple Account. A free one is enough, but
  [Apple limits it](https://developer.apple.com/help/account/basics/about-your-developer-account/):
  **the app stops opening after 7 days** and you have to install it again from
  Xcode. A paid Apple Developer membership removes that limit.

**Build the project**

1. Download the source of the same release as your desktop app:

   ```sh
   git clone --depth 1 --branch mobile-v1.0.0-beta.3 https://github.com/Rotvie/learnharness.git
   cd learnharness/mobile
   npm ci
   open -e app.json
   ```

2. In `app.json`, change `bundleIdentifier` under `ios` to one of your own, such as
   `com.yourname.learnharness`, and save. Apple lets only one account use each
   identifier. Keep the same one for later updates.
3. Create the Xcode project and open it:

   ```sh
   npx expo prebuild -p ios
   open ios/LearnHarness.xcworkspace
   ```

**Install it from Xcode**

1. In **Xcode → Settings → Apple Accounts**, add your Apple Account.
2. Connect the iPhone or iPad with a cable, unlock it and tap **Trust**.
3. Select the **LearnHarness** project, then the **LearnHarness** target. In
   **Signing & Capabilities**, turn on **Automatically manage signing** and choose
   your team.
4. In **Product → Scheme → Edit Scheme → Run**, set **Build Configuration** to
   **Release**. A Debug build works only while your Mac is serving it.
5. Choose your device at the top of the window and press **Run**.
6. If the device asks for it, turn on
   **Settings → Privacy & Security → Developer Mode** and restart.
7. If it says the developer is not trusted, open
   **Settings → General → VPN & Device Management**, choose your account and trust it.

When the app expires, connect the device and press **Run** again. Do not delete the
app first, because you could lose unsent drafts.

### Android

1. Download the `.apk` from the same release as your desktop app and open it.
   Android will ask you to allow installs from your browser.
2. Newer versions install over the old one.

## 3. Connect the phone

1. Put both devices on the same Wi-Fi, or connect both to Tailscale.
2. On the computer, open **Settings → Mobile**, turn on **Allow mobile connections**,
   check the address and choose **Connect a device**.
3. On the phone, open **Settings → Scan pairing code**, scan it, check the
   computer's name and tap **Connect securely**. Allow camera and local network access if asked.

Keep the computer awake and LearnHarness open while you use the phone.

Only want a look? The phone app has **Settings → Explore example sessions**, which
needs no computer.

## If something fails

- **The code expired:** codes last ten minutes and work once. Generate a new one.
- **The phone cannot find the computer:** check that both are on the same network.
  Guest and office Wi-Fi often block devices from reaching each other; Tailscale
  avoids that. On iPhone, also check
  **Settings → Privacy & Security → Local Network**.
- **Xcode cannot register the bundle identifier:** somebody already uses it. Choose
  another in `app.json` and run `npx expo prebuild -p ios` again.
- **The iPhone app opens to a development screen or asks for a server:** it was built
  as Debug. Set the scheme to Release and run it again.

Report other problems in [Issues](https://github.com/Rotvie/learnharness/issues) with
your device model, system version and a screenshot. Issues are public, so leave out
pairing codes, keys and private sessions.
