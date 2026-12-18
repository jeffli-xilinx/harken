# Harken

**Speak. Build. Go.**

A super lightweight, voice-first orchestrator for AI coding agents.

- **Voice-first interaction:** dictate prompts, hear responses read aloud, or use
  opt-in hands-free mode.
- **Copy and paste screenshots:** copy a screenshot to your clipboard and paste
  it directly into the composer, preview it, and send it with your prompt. Image
  file selection is also available.
- **Your existing terminal sessions:** work with the same live coding-agent
  sessions, with no replacement agent or copied conversation.
- **Fast thread navigation:** switch between numbered, searchable, reorderable
  threads with keyboard shortcuts.
- **Prompt queues:** line up follow-up work while the coding agent is busy.
- **Build wherever you are:** use a browser or Windows desktop app, with a compact,
  phone-friendly web interface for building on the go.

## See Harken

Desktop browser view with numbered threads, formatted responses, and a compact
composer:

![Harken desktop browser with synthetic coding sessions](docs/images/desktop-conversation.png)

**Copy, paste, preview, and send screenshots with your prompt:**

![Pasted synthetic screenshot preview in the composer](docs/images/screenshot-paste.png)

All examples use synthetic data, not real sessions. See the
[illustrated guide](docs/ui-tour.md) for phone layouts, thread switching,
connection settings, and voice controls. These are browser captures, not proof of
real-device iPhone or native Windows behavior.

## Developer beta

Harken presents existing Herdr-hosted coding sessions in a browser or Windows
client. It does not start a replacement agent. The current session adapter
supports Claude Code; Codex and arbitrary standalone terminals are not yet
implemented. Phone use requires a working local SSH forward or a separately
configured trusted HTTPS endpoint.

Start with [Quick Start](docs/quick-start.md) and read
[Known Limitations](docs/known-limitations.md) before enabling sending.

## Install the Harken server

Download the **0.2.3 beta** server wheel and unsigned Windows installer from the
[GitHub release](https://github.com/jimw567/harken/releases/tag/v0.2.3). The server
requires Linux, Python 3.10+, compatible Herdr metadata, and an existing session.
Install into your preferred Python environment:

```sh
python3 -m pip install --upgrade https://github.com/jimw567/harken/releases/download/v0.2.3/harken_server-0.2.3-py3-none-any.whl
harken-server --version
harken-server --discover
```

Windows runs the desktop client, not the Linux session host. The unsigned
installer may show a Windows trust warning. Read the release notes and verify
published checksums; use only artifacts from this repository's release.

For a source checkout, use a virtual environment and install with `pip install .`.
Pillow is required for validated screenshot support in the current source.
Optional extras are `local-stt` and `qr`. Speech models are separate explicit
downloads; startup never downloads them automatically.

## Build the macOS desktop app

The desktop client can also be built as an unsigned macOS app (requires Rust
1.92 or newer, Node 22 and Xcode command line tools). Like the Windows client,
it connects to a separately started Linux server over SSH.

```sh
npm ci --ignore-scripts
npm run desktop:build
```

The bundle is written to `src-tauri/target/release/bundle/macos/Harken.app`.
It is not signed or notarized, so Gatekeeper may block it on first launch.

## Sending and queues

Sending is disabled unless you explicitly start with `--enable-send` and a
private persistent `--state-dir`. Example (choose a writable directory suitable
for your host):

```sh
harken-server --discover --enable-send --state-dir "/scratch/$USER/harken-state"
```

The server binds only to 127.0.0.1:4317 and prints a private fragment-token URL.
That token grants access to allowed conversations and enabled actions. Protect
it and its QR image like a password. The browser stores it only in tab-scoped
sessionStorage. A restart generates a new token. To reuse an existing browser
tab, choose Settings > Connection and paste the new token, or click Update token
in the connection notice after a token rejection (HTTP 401), not a network
failure. Harken verifies it with the current server and reloads
the same tab, retaining saved drafts/selection and never replaying prompts.
Unsaved screenshot previews and page-only history do not survive that reload.

Personal skills are blocked by default. To enable selected skills, create a
private (mode `0600`) `config.json` inside `--state-dir`, for example
`{"allowed_skills": ["/pr", "/my-review"]}`, and restart the server. Settings >
Personal skills shows the loaded whitelist. Built-in restrictions still apply;
skills cannot be queued. See [command policy](docs/commands.md) for the format,
limits, and security implications.

**Coordinated control is not atomic safe concurrent control.** Herdr lacks an
atomic expected-session/draft guard. Avoid simultaneous terminal typing, pane
changes, and other controllers while Harken submits. Normal CLI permissions
still apply; Harken does not automatically approve tools.

The durable journal records request IDs before dispatch. Unconfirmed receipts
expire after 30 seconds without automatic retry; expiry is not proof of failure
or success. A server-owned worker can continue resumed queues after the browser
disconnects when Continue when disconnected is enabled. Queues restart paused.
Later turns still require the observed working/idle lifecycle, but receipt expiry
can release the delivery barrier without confirmed receipt. See
[queue behavior](docs/queue.md). Do not enqueue work you are unwilling to have
submitted while the client is closed.

## Voice and images

- [Dictation](docs/dictation.md): local CPU inference or explicitly selected cloud
  APIs; provider keys remain on the Harken server.
- [Hands-free and read-back](docs/handsfree.md): opt-in voice commands and local
  browser voices. Recognition can change meaning or misrecognize commands.
- [Voice platform support](docs/voice-platforms.md): Windows microphone/playback
  runtime verification and physical iPhone testing remain incomplete.
- [Screenshots](docs/screenshots.md): one validated PNG/JPEG, local preview until
  Send, then a private host file reference. Not native inline image delivery.
- [Remote browser setup](docs/mobile-browser.md): trusted origin, reverse proxy,
  certificate and optional private QR setup; no automatic network exposure.
- [Model selection](docs/model-switching.md): configured CLI catalog, not universal
  account/model discovery; requested changes are not automatically confirmed.
- [Keyboard shortcuts and thread ordering](docs/keybindings.md).

Audio, drafts, images, and transcripts can be sensitive. Local inference means
processing on the server host, not necessarily on the microphone device. Cloud
transcription sends selected audio/vocabulary to that provider. Read-back never
silently falls back to a cloud voice. Screenshot files and journal records are
retained privately; no automatic attachment cleanup is implemented.

## Validation and security

```sh
python3 -B -I test_server.py
python3 -B -I -m unittest discover -s tests -p 'test_*.py'
node --check ui/app.js
```

Browser suites under `tests/ui-*.cjs` require Playwright and Chrome; set
PLAYWRIGHT_MODULE and CHROME_BIN when needed. Tests mock agents, microphones,
providers and native IPC. They do not establish real-device reliability.

Markdown is sanitized with vendored marked and DOMPurify. Third-party licenses
and T3 UI adaptation notices are included under `ui/`. Review
[security scope](SECURITY.md) before exposing an endpoint or sharing a token.

## License

Harken is licensed under the [MIT License](LICENSE).
Copyright (c) 2026 Jim Wu.

Third-party components and adaptations retain their respective licenses and
copyright notices. See [third-party notices](ui/THIRD_PARTY_NOTICES) and the
license files under [ui/vendor](ui/vendor).
