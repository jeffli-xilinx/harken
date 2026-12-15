# Harken

**Speak. Build. Go.**

A lightweight, voice-first window into your coding sessions. Everywhere.

## Developer preview

Harken presents existing Herdr-hosted coding sessions in a browser or Windows
client. It does not start a replacement agent. The current session adapter
supports Claude Code; Codex and arbitrary standalone terminals are not yet
implemented. Phone use requires a working local SSH forward or a separately
configured trusted HTTPS endpoint.

Start with [Quick Start](docs/quick-start.md) and read
[Known Limitations](docs/known-limitations.md) before enabling sending.

## Install the Harken server

The published 0.1.0 wheel is an older preview and does not contain all features
in the current working tree. Do not substitute a nonexistent release URL.

```sh
python3 -m pip install https://github.com/jimw567/harken/releases/download/v0.1.0/harken_server-0.1.0-py3-none-any.whl
harken-server --discover
```

For a source checkout, use a virtual environment and install with `pip install .`.
Pillow is required for validated screenshot support in the current source.
Optional extras are `local-stt` and `qr`. Speech models are separate explicit
downloads; startup never downloads them automatically.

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
sessionStorage. A restart generates a new token.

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
