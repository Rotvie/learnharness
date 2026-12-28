<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/lh_banner_dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/lh_banner_light.png">
    <img src="docs/assets/lh_banner_light.png" alt="LearnHarness" width="640">
  </picture>
</p>

<p align="center"><strong>An agent harness for learning. On your computer, iPhone, iPad and Android.</strong></p>

<p align="center">
  <a href="#what-you-can-do">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/Rotvie/learnharness/issues">Issues</a>
</p>

A tutor that finds out what you already understand and builds from there, one question at a time. This fork of [LearnHarness](https://github.com/amosblomqvist/learnharness) takes it off the desk: study from your phone or tablet, or talk an idea through out loud.

<p align="center">
  <img src="docs/assets/fork-ipad-voice.png" width="820" alt="LearnHarness on an iPad: the session list beside the recap of a voice conversation about elliptic curves, with the tutor's drawing of P + Q">
</p>

*A voice conversation on the iPad: what you explained, what is still open, and what the tutor drew. Screens show the current branch; see [what beta 3 includes](#install).*

## What you can do

| Pick up where you left off | Learn step by step | Answer and say how sure you are |
|:---:|:---:|:---:|
| <img src="docs/assets/fork-iphone-home.png" width="250" alt="The session list on an iPhone, with a Continue button for the question that is waiting"> | <img src="docs/assets/fork-iphone-lesson.png" width="250" alt="A lesson on PCA on an iPhone, with formulas"> | <img src="docs/assets/fork-iphone-quiz.png" width="250" alt="A quiz on an iPhone with an answer chosen, a confidence scale and buttons to add a photo"> |

- **Learn anywhere.** Your lessons, quizzes and practice on iPhone, iPad and Android. Type, dictate, or send a photo of your handwritten work.
- **Talk with a voice tutor.** Pick a concept and talk it through, in Spanish or English. The tutor asks one question at a time, can draw as you talk and has you explain the idea back.
- **Keep talking.** Every conversation saves what you explained and what is still open. The next call starts from there. If it began in a study session, you can also send the open points back to it.
- **Practice cold.** Solve a problem without being told which idea it needs, then defend a step. [How it works](docs/getting-started.md#start-a-session)
- **Continue in one tap.** The home screen takes you straight back to the question that is waiting.
- **Pair with your computer.** Scan a QR code to connect. Your computer stores your sessions and API keys. [How your data is used](docs/getting-started.md#data-privacy-and-usage)

The same session on the computer, in the Lab Dark theme:

![A lesson on the computer in the Lab Dark theme, with a question waiting for an answer](docs/assets/fork-session.png)

## Install

You need two apps from this fork: one on your computer, one on your phone or tablet.

| Device | Get it |
|---|---|
| Mac (Apple Silicon), Ubuntu 24.04 (x64) | [Download](https://github.com/Rotvie/learnharness/releases) · [steps](docs/mobile/install.md#1-install-the-desktop-app) |
| iPhone, iPad | [Build it with Xcode](docs/mobile/install.md#iphone-and-ipad) |
| Android (experimental) | [Download](https://github.com/Rotvie/learnharness/releases) · [steps](docs/mobile/install.md#android) |

Beta 3, the current download, includes lessons, quizzes and practice. For voice, cold practice, Continue and the Lab themes, build the [desktop](docs/development.md) and [phone](mobile/README.md) apps from this branch. Voice needs your own [ElevenLabs key](docs/getting-started.md#voice-sessions-on-the-phone).

This is an unofficial fork. The phone app started as [rauldoesnothing's iOS companion](https://github.com/amosblomqvist/learnharness/pull/1181). From here on, this is the original README, and its downloads are the official desktop app, which does not pair with the phone.

---

## About LearnHarness

LearnHarness uses AI agents to plan and teach lessons from your current understanding to your goal. It builds a detailed picture of what you understand and how you reason. That picture is updated as you learn.

Instead of just giving you an explanation, it uses your answers and thinking to decide what you need next. Teaching builds understanding one reasoning step at a time. Practice makes it usable. A persistent knowledge graph carries it across sessions.

![LearnHarness teaching session](docs/assets/teaching-session.png)

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence, and thinking show it where to start.
2. **Plan.** It works out a dependency map from that starting point to your goal. You can see the plan, and the lesson adapts when your understanding turns out different.
3. **Teach.** Each step builds on something you already understand. You predict, get an explanation, and check your understanding. Confusions are repaired before anything is built on them. The aim is for the goal to feel obviously true, not merely familiar.
4. **Practice.** Separate sessions pose varied problems that require the right knowledge to come to mind without being named first. Problems and hints adapt to your reasoning.

**Think out loud.** The thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. This is how the agent gets a detailed picture rather than just a record of right and wrong answers. You can type or use dictation.

**Bring your files.** In the desktop app, attach PDFs, photos, or any other file with the paperclip, or drag them in. The file stays where it is: the message carries its path, and the agent reads it from there.

The agent can also research questions in the background, create visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures it crops straight out of your PDFs, such as lecture slides), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the source sessions. You can also import notes.

Future teaching sessions can read the graph instead of starting from scratch. Practice sessions can draw their material from it. It stores the ideas and their connections, not ratings of your ability.

![LearnHarness knowledge graph](docs/assets/knowledge-graph.png)

## Download and get started

**[Download from learnharness.ai](https://learnharness.ai)** · [GitHub Releases](https://github.com/amosblomqvist/learnharness/releases)

- **macOS (Apple Silicon):** signed and notarized DMG. Drag the app to Applications.
- **Windows (x64):** run the installer. It is currently unsigned; Windows may show an “unknown publisher” or SmartScreen warning.
- **Linux (x64):** make the AppImage executable and open it, or install the Debian/Ubuntu `.deb`.

Choose your models, then start a session with what you want to understand. You can use provider API keys, supported subscription connections in the desktop app, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server. Dictation supports cloud services, a custom transcription server, and on-device Parakeet with an explicitly downloaded speech model.

For optional web search, add a key under Settings → Providers → Search for Tavily, Brave, Exa, Firecrawl, hosted Ollama, or DeepSeek Search. DeepSeek Search sends queries to DeepSeek and uses your account balance. Adding a DeepSeek model key alone does not activate search.

See [Getting started](docs/getting-started.md) for model setup, dictation, files, and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for advanced cache preferences.

All three platforms support in-app updates.

## Your keys, your data

- **Your keys and models.** No LearnHarness subscription or markup. Billing depends on your provider, CLI configuration, subscription, or local setup. The live cost meter estimates known API costs, not subscription, CLI, or custom-endpoint charges.
- **Local storage.** Your chats, graph, settings, and API keys live on your machine. Learning records are plain files you can inspect.
- **External services.** Models run through your configured providers. Model requests send the context needed for the task; web research and dictation also contact external services. Local storage does not mean offline processing.
- **Inspectable behavior.** System prompts are visible and editable. The app is open source under the AGPL-3.0 license.

## Development and support

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # fixtures and fake providers
```

See the [documentation index](docs/README.md) for all guides, [development](docs/development.md) for setup and checks, [architecture](docs/architecture.md) for the runtime, [keyboard shortcuts](docs/keyboard.md), [themes](docs/themes.md) for the theme file format, and [desktop builds and releases](docs/desktop-release.md).

For trusted local plugins, start with the [authoring guide and capability map](docs/plugin-authoring.md), or open **Settings → Community plugins → Download authoring skill** for the guide, examples and SDK in one ZIP. To publish a release ZIP for automatic Community catalog discovery, see [Get your plugin discovered](docs/plugin-authoring.md#get-your-plugin-discovered). Use [`examples/plugins/`](examples/plugins/) for small runnable templates, [`plugins/`](plugins/) for feature source projects, and the [host architecture](docs/plugin-architecture.md) for internals.

Questions, bug reports, and feature requests: [GitHub Issues](https://github.com/amosblomqvist/learnharness/issues).

Security vulnerabilities: report privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License

[AGPL-3.0](LICENSE)

The app is free and open forever. If we ever charge for anything, it will be for convenience — managed keys, hosting — never for features you can run locally.
