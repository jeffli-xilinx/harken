# Windows Desktop Quick Start

Harken 0.2.3 Beta connects to existing Herdr-hosted coding sessions on a Linux
host. The Windows app owns its SSH tunnel; it does not start Herdr, the coding
agent, or the Harken server. The installer is unsigned. Build success and mocked
IPC tests are not a claim of fully validated Windows microphone, sleep/reconnect,
or WebView keyboard behavior.

## Start the Linux Server

Install the server wheel into your normal Python environment:

```sh
python3 -m pip install --upgrade https://github.com/jimw567/harken/releases/download/v0.2.3/harken_server-0.2.3-py3-none-any.whl
harken-server --version
harken-server --discover
```

Read-only is the default. `--discover` authorizes selected-thread reading of
supported sessions for this account. Use `--allow-session SESSION_UUID` for
narrower access. Keep the server terminal running and protect its printed private
URL. Desktop setup needs only the token after `#token=`. Restart changes it.

## Prepare SSH

Windows OpenSSH Client, a reachable Linux host, and key authentication are
required. Verify the host fingerprint and key access independently before using
Harken. The app enforces existing known_hosts and does not answer password/MFA
prompts, accept unknown host keys, or weaken verification.

Use a real hostname or `user@hostname`, not an SSH config alias. The current app
ignores SSH configuration files: custom identity paths/ports, jump hosts, and
ProxyCommand are not supported. Default identity files and ssh-agent can be used.
VPN may be required. Never paste a private key into Harken or chat.

## Install and Connect

Download the unsigned x64 Windows installer from the
[0.2.3 Beta release](https://github.com/jimw567/harken/releases/tag/v0.2.3), verify
its published SHA-256, and install it. Windows may display a trust warning.

1. Start Harken and enter the SSH hostname or `user@hostname`.
2. Paste the current Harken server token and click Connect.
3. Check Settings > About for client/server versions and protocol compatibility.
4. Select the intended thread. Read-only access is a good first test.

The SSH hostname is remembered locally. The token is held only in native process
memory and is discarded on disconnect/exit. No separate Termius or editor-owned
forward is needed; the app reserves its own local port and forwards remote
127.0.0.1:4317. Keep the server's remote port at 4317 for this client.

HTTP/health failures trigger conservative tunnel recovery. An SSH exit can
require explicit reconnect because authentication, host-key and transport errors
are not always distinguishable. Recovery does not replay a message.

## Enable Coordinated Sending

Stop and restart your Linux Harken server with the same durable, private,
host-local state directory outside HOME and temporary cleanup:

```sh
harken-server --discover --enable-send --state-dir "/scratch/$USER/harken-state"
```

Reconnect the app using the new token. The directory must be owner-only (0700).
It contains sensitive prompts, delivery IDs and screenshot references; preserve
it across restarts. Losing it loses durable duplicate protection.

Choose an idle/done thread and send once. Do not type in the terminal or use
another controller concurrently: Herdr does not provide an atomic identity/draft
guard. Ordinary prompts can be queued while busy. Queues restart paused but,
once resumed, continue when disconnected by default. Unconfirmed receipts expire
after 30 seconds without replay; expiry is not proof of failure or success.

## Useful Features

- Paste a copied screenshot into the composer for a preview; Send uploads it as
  a private host file reference. Agent file-reading/vision support still applies.
- Use dictation or explicitly enable local-provider hands-free mode. Standalone
  commands are `submit message`, `discard`, and `stop listening`; no wake phrase.
  Stop remains available during capture, startup, and transcription. Auto-read
  starts silent after reload and requires page-local opt-in.
- Ctrl+Tab / Ctrl+Shift+Tab cycle recent threads; Alt+Q / Alt+Shift+Q is an
  alternative. Hold the modifier, cycle, and release to select. Ctrl+K or
  Ctrl+Shift+K opens the searchable numbered switcher.
- While working with an empty draft, Send becomes Stop agent. With text or a
  screenshot, use More > Stop agent. It pauses Harken queues and requests one
  Escape; it does not undo work or guarantee cancellation.
- HTTP/HTTPS links without embedded credentials open in the system browser.
- Supported slash commands and personal skill configuration are documented in
  [Commands](commands.md). Normal CLI tool permissions still apply.

## Build From Source on Windows

Requires Node.js, Rust, Microsoft C++ Build Tools, and WebView2 as documented by
Tauri. Keep build/cache output on an appropriate local scratch volume.

```powershell
npm ci --ignore-scripts
cargo test --manifest-path src-tauri/Cargo.toml --locked
npm run desktop:dev
```

For an unsigned installer:

```powershell
npm run desktop:build -- --ci
```

The repository's Windows workflow provides repeatable compilation, Rust tests,
and NSIS packaging. The beta-release workflow creates a draft prerelease only
after both the server wheel and Windows build succeed. It does not sign binaries
or prove real-device voice and reconnection behavior.

See [Quick Start](quick-start.md), [Known Limitations](known-limitations.md),
[Voice Platforms](voice-platforms.md), and [Security](../SECURITY.md).
