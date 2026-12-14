# Harken

Lightweight graphical companion for existing terminal agent sessions.

## Working read-only preview

The first executable slice is a dependency-free browser GUI and Python host companion. It displays projects, threads, and recent exchanges from explicitly allowed live Herdr/Claude sessions. It polls for saved messages every three seconds and retries connection failures. It does not create agents, send prompts, edit transcripts, or manage SSH forwarding yet.

A Tauri Windows desktop implementation is now included: bundled GUI, native connection form, app-managed SSH forwarding, and authenticated companion access. Its browser and mocked desktop-bridge interactions have been exercised in Chrome on Linux. Windows cross-target Rust type-checking passed, including generated Tauri configuration. An actual Windows installer has NOT yet been linked, built, or run. Use the manual Windows Actions workflow after pushing the source with explicit authorization.

See [Windows setup](docs/windows-quickstart.md). The initial desktop tunnel supports directly reachable hostnames and default SSH keys/agent, not SSH config aliases/jump hosts. Sending stays disabled.

### Run on the session host

Requires Python 3.10+ and Herdr 0.8.0-compatible CLI metadata. Use your normal development Python environment (for this workspace: harken-dev).

For GUI discovery of your running Herdr Claude sessions, manually start:

```sh
python -I server.py --discover
```

This explicitly authorizes authenticated discovery and reading the thread you select; it does not start Herdr or any agents. Discovery currently covers Herdr-recognized Claude sessions, not arbitrary standalone Claude processes.

For a narrower allowlist, find the exact desired Claude session ID in `herdr --session main agent list`, then run:

```sh
python -I server.py --allow-session <claude-session-uuid>
```

Repeat `--allow-session` for each explicitly selected session. Only these sessions are exposed. The server binds to `127.0.0.1:4317` and prints a URL with a per-process authentication token. Open that URL locally. Do not share it or paste it into tickets; it grants read access to the allowed conversations. The browser removes the token from the address bar and keeps it in tab-scoped sessionStorage, so refreshing the same tab stays connected. Closing the tab or restarting the companion may require the newly printed URL. The selected thread and width preference are remembered locally; stale thread identities are never automatically rebound.

For a browser on another machine, a separately established SSH local forward is temporarily required. Built-in forwarding is planned, not implemented. Do not bind the server to an external interface to bypass this limitation.

The protocol provides complete saved text records, not token streaming. The recent-history tail is bounded to 2 MiB and up to 40 message records. Historical branches are filtered by the last observed parent chain; lifecycle/compaction compatibility needs more coverage. Tool output, hidden internal records, and sidechains are not shown. Messages render formatted Markdown: headings, lists, emphasis, tables, links, and code blocks with copy controls. Raw transcript HTML is escaped, output is sanitized, remote images are not loaded, and links are restricted to HTTP/HTTPS.

Markdown dependencies are vendored locally (no runtime CDN): marked 15.0.12 and DOMPurify 3.5.0, with licenses in ui/vendor. Dependency audit reported zero vulnerabilities when added.

### Tests

```sh
python -I test_server.py
node --check ui/app.js
```

No third-party runtime Python or JavaScript packages are required. Browser smoke tooling used during development lives outside the repo in scratch storage.

## Safety limitation

Herdr's current input interface does not expose atomic expected-session guards or structured draft detection. The composer is deliberately disabled. Do not work around it with raw keys or transcript writes. See `docs/integration-findings.md`.

## Planning

- `docs/requirements.md`: confirmed requirements versus proposals
- `docs/prototype-plan.md`: Windows-first plan, then iPhone with GitHub macOS builds
- `docs/integration-findings.md`: verified interfaces and open safety gaps
