# Quick Start

Harken is a browser or desktop window into existing terminal coding sessions. It does not start an agent. These instructions describe the 0.2.3 developer beta. Start with read-only access on a trusted Linux session host.

## Install and Start

Requirements: Linux, Python 3.10 or newer, a compatible Herdr installation (0.8.0 metadata), and an existing supported session. Install the wheel into your preferred Python environment:

```sh
python -m pip install --upgrade https://github.com/jimw567/harken/releases/download/v0.2.3/harken_server-0.2.3-py3-none-any.whl
harken-server --version
harken-server --allow-session SESSION_UUID
```

For development from a source checkout, use `python -m pip install .` instead.
The Windows installer is available on the same [release page](https://github.com/jimw567/harken/releases/tag/v0.2.3); it connects to a separately started Linux server over SSH.

Harken lists only Claude sessions that Herdr reports with a session ID, which needs the Herdr Claude integration. Run `herdr integration install claude` once, then restart or resume existing Claude sessions. The server prints a warning at startup if the integration is missing.

Replace `SESSION_UUID` with the exact session identifier from `herdr --session main agent list`. Repeat `--allow-session` for more sessions. Alternatively, `harken-server --discover` explicitly authorizes discovery and selected-thread reading of supported sessions for your account.

Open the printed loopback URL on the same machine. The URL includes a bearer token: anyone holding it can access the allowed conversations and any enabled actions. Do not share it, log it, or include it in screenshots. Restarting the server changes the token. Reuse the tab through Settings > Connection; paste the new token and click Reconnect. Only a rejected token displays an Update token button in the main conversation. Connection failures show a retry notice without requesting a new token. Close the browser tab when finished.

For another computer, use your own SSH local forward rather than exposing the server:

```sh
ssh -N -L 4317:127.0.0.1:4317 USER@HOST
```

Open the printed URL through that forward. Use a trusted browser/device. The token is kept in tab-scoped browser storage; some UI preferences persist locally.

For direct browser access without an SSH forward, use an optional trusted HTTPS
reverse proxy and the exact `--public-origin`. Both routes keep token
authentication; forwarding requires no certificate. Follow the
[remote browser guide](mobile-browser.md) for certificate, proxy, and phone setup.

## Browser Controls

![Connection settings with an empty token field and Reconnect button](images/connection-settings.png)

Synthetic browser fixture: after a server restart, replace the token in Settings >
Connection. The pictured password field is empty; no real credential is shown.
See the [illustrated UI tour](ui-tour.md) for desktop, phone, screenshot-paste,
thread-switcher, and voice examples.

## Optional Sending

Read-only is the default. To enable coordinated submission, choose a durable, private, host-local state directory outside your home directory and temporary cleanup:

```sh
harken-server --allow-session SESSION_UUID --enable-send --state-dir /ABSOLUTE/PRIVATE/STATE_DIR
```

Replace the placeholder; the directory must be owned by your account with mode 0700. Keep the same directory across restarts. It contains sensitive prompts, delivery records, and screenshots. File permissions are not encryption.

Select the intended session and verify its identity before sending. Do not type in or control the same terminal concurrently. Click Send once. An acknowledgment is not completion. Unconfirmed receipts are discarded after 30 seconds without resending; this does not prove the prompt was never delivered. Do not repeat an uncertain prompt without inspecting the terminal.

Queued prompts require special care: resumed queues can run while disconnected, by default. Pause queues or disable Continue when disconnected if that is not intended. Queues restart paused.

Voice and screenshots are optional. Review provider setup and privacy before enabling voice; hosted transcription sends audio to the configured provider. Screenshots stay in the composer until Send and then become private host files referenced by the CLI, not native inline attachments.

See [Known Limitations](known-limitations.md), [Queues](queue.md), [Dictation](dictation.md), and [Screenshots](screenshots.md). Release checks cover synthetic API/media/agent fixtures and a clean-wheel installation smoke test. They do not replace real-device microphone, iPhone, or live CLI validation. Start with a small, informed beta group.
