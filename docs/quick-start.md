# Quick Start

Harken is a browser window into existing terminal coding sessions. It does not start an agent. These instructions describe the unpublished 0.2.0 release candidate built from source. Start with read-only access on a trusted Linux session host.

## Install and Start

Requirements: Python 3.10 or newer, a compatible Herdr installation (0.8.0 metadata), and an existing supported session. From a source checkout:

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install .
harken-server --help
harken-server --allow-session SESSION_UUID
```

Replace `SESSION_UUID` with the exact session identifier from `herdr --session main agent list`. Repeat `--allow-session` for more sessions. Alternatively, `harken-server --discover` explicitly authorizes discovery and selected-thread reading of supported sessions for your account.

Open the printed loopback URL on the same machine. The URL includes a bearer token: anyone holding it can access the allowed conversations and any enabled actions. Do not share it, log it, or include it in screenshots. Restarting the server changes the token. Close the browser tab when finished.

For another computer, use your own SSH local forward rather than exposing the server:

```sh
ssh -N -L 4317:127.0.0.1:4317 USER@HOST
```

Open the printed URL through that forward. Use a trusted browser/device. The token is kept in tab-scoped browser storage; some UI preferences persist locally.

## Optional Sending

Read-only is the default. To enable coordinated submission, choose a durable, private, host-local state directory outside your home directory and temporary cleanup:

```sh
harken-server --allow-session SESSION_UUID --enable-send --state-dir /ABSOLUTE/PRIVATE/STATE_DIR
```

Replace the placeholder; the directory must be owned by your account with mode 0700. Keep the same directory across restarts. It contains sensitive prompts, delivery records, and screenshots. File permissions are not encryption.

Select the intended session and verify its identity before sending. Do not type in or control the same terminal concurrently. Click Send once. An acknowledgment is not completion. Unconfirmed receipts are discarded after 30 seconds without resending; this does not prove the prompt was never delivered. Do not repeat an uncertain prompt without inspecting the terminal.

Queued prompts require special care: resumed queues can run while disconnected, by default. Pause queues or disable Continue when disconnected if that is not intended. Queues restart paused.

Voice and screenshots are optional. Review provider setup and privacy before enabling voice; hosted transcription sends audio to the configured provider. Screenshots stay in the composer until Send and then become private host files referenced by the CLI, not native inline attachments.

See [Known Limitations](known-limitations.md), [Queues](queue.md), [Dictation](dictation.md), and [Screenshots](screenshots.md). A clean-wheel installation smoke test is still required before release.
