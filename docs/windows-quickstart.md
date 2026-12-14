# Windows desktop quickstart

Status: initial Tauri desktop source implemented. Browser compatibility, mocked native-bridge GUI tests, and Windows cross-target Rust type-check pass. A scratch-only LLVM resource-compiler alias enabled `cargo check --locked --target x86_64-pc-windows-gnu` to complete. This is not linking, installer generation, or Windows execution. A Windows build and device validation are required before claiming a tested installer.

## VDI companion

Start Herdr and your Claude sessions as usual. Harken does not start them or start its companion automatically.

On the VDI, manually run the companion in your normal Python environment:

```sh
python -I server.py --discover
```

For this workspace activate the `harken-dev` conda environment first (`conda activate harken-dev`), or use `conda run -n harken-dev python` in place of `python`.

`--discover` explicitly authorizes the holder of the companion token to discover this user's live Herdr Claude sessions and read a selected thread. It does not read all conversation files at startup. Only select conversations you intend to view. Other operating-system users are not enumerated, and no agent input is supported.

For narrower access, use `--allow-session <uuid>` instead. These modes are mutually exclusive.

The server listens only on VDI loopback port 4317 and prints a private access URL. Use the token after `#token=` in desktop connection setup. Keep the terminal open. Restarting the companion generates a new token.

## SSH preparation on Windows

The initial desktop implementation uses Windows OpenSSH with default keys/agent and existing known_hosts. It deliberately ignores SSH configuration files in this first slice, so SSH aliases, custom identity paths/ports, ProxyCommand, and jump-host routing are not yet supported. Enter a directly reachable hostname or user@hostname, not a config alias. Verify the host fingerprint and default-key authentication independently first. VPN may be required. No password or MFA prompt is answered automatically. Harken must stop for authentication or host-key errors rather than weakening verification.

Do not paste private keys into Harken or chat. The desktop client does not start a remote shell command or launch the companion.

## Build and testing boundaries

The repository provides `.github/workflows/windows-desktop.yml`, a manually triggered GitHub Actions Windows build producing unsigned installer artifacts, not a public GitHub release. The workflow needs the source pushed to GitHub and an authorized dispatch before an installer exists. Nothing is pushed automatically.

Unsigned installers may trigger Windows SmartScreen warnings. Production signing is not configured. A successful CI build is not evidence of working Windows sleep/reconnect or an installed app; those require real Windows 11 testing.

### Build on Windows locally

Requires Node.js, Rust, Microsoft C++ build tools, and WebView2 as documented by Tauri. With those installed, from the repository:

```powershell
npm ci --ignore-scripts
npm run desktop:dev
```

For an installer:

```powershell
npm run desktop:build -- --ci
```

The app bundles the existing UI. Enter a directly reachable SSH target and the companion token. It owns the SSH child process and local forwarding port; do not create a Termius forward for it. The token remains only in native process memory and is discarded on disconnect/exit, so this initial version asks for it again on app restart.

The initial desktop view intentionally renders external links non-clickable until a safely scoped system-browser opener is added.

HTTP/health failures trigger a delayed tunnel recovery attempt. An SSH process that exits during reconnection requires an explicit reconnect, since this first version cannot reliably distinguish authentication/host-key failures from other SSH exits. This is deliberately conservative; completely unattended recovery for all network scenarios is not yet verified.

## Current integration limits

- Discovery covers Herdr-recognized Claude sessions. Running Claude processes outside Herdr are not yet discovered or attachable.
- Prompt sending and approvals remain disabled.
- Recent transcript records update periodically; this is not token streaming.
- Terminal history is not modified or cleared.
- Do not run a separate manual forward on an app-owned local port; the app should select/manage its own tunnel endpoint.
