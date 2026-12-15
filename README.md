# Harken

Lightweight graphical companion for existing terminal agent sessions.

## Working GUI preview

The first executable slice is a dependency-free browser GUI and Python host companion. It displays projects, threads, and recent exchanges from explicitly allowed live Herdr/Claude sessions. It polls for saved messages every three seconds and retries connection failures. It does not create agents or edit transcripts. Sending is read-only by default; coordinated live submission requires explicit companion opt-in described below. Browser forwarding remains manual; the desktop source owns its SSH tunnel.

A Tauri Windows desktop implementation is now included: bundled GUI, native connection form, app-managed SSH forwarding, and authenticated companion access. Its browser and mocked desktop-bridge interactions have been exercised in Chrome on Linux. Windows cross-target Rust type-checking passed, including generated Tauri configuration. An actual Windows installer has NOT yet been linked, built, or run. Use the manual Windows Actions workflow after pushing the source with explicit authorization.

See [Windows setup](docs/windows-quickstart.md). The initial desktop tunnel supports directly reachable hostnames and default SSH keys/agent, not SSH config aliases/jump hosts. Model changes and approvals remain disabled.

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

Herdr's current input interface does not expose atomic expected-session guards or structured draft detection. Strict safe submission remains unresolved. User-approved coordinated LIVE mode is available as a narrower, explicitly acknowledged operation:

```sh
python -B -I server.py --discover --enable-send --state-dir "/scratch/$USER/harken-state"
```

Prefer persistent host-local scratch outside HOME over NFS for faster state I/O. Keep the state directory outside temporary cleanup; scratch is not shared between hosts or guaranteed backed up. The directory must be owned by you with mode 0700; a missing directory is created privately. The SQLite journal contains prompt text and must be treated as sensitive. Keep the same journal across companion restarts; deleting/replacing it loses duplicate and pending-request protection.

Open the companion's newly printed URL, select an idle/done session, and acknowledge the coordinated-control warning. Do not type in, replace, restart, or drive the same pane from another controller while submitting. Exact identity is rechecked immediately before dispatch, but there is still a race until Herdr accepts the input. This is NOT fully safe concurrent control.

Click Send once. Busy/blocked/unknown agents, slash commands, control characters, and oversized prompts are rejected. The durable journal records intent before dispatch and never automatically retries. `submitted` means CLI acknowledgment, `observed` means exact user-text transcript evidence, and neither means the agent completed the work. Uncertain delivery remains blocked; inspect the original terminal, do not resubmit or delete the journal to bypass it. The current version has no manual reconciliation UI for requests that cannot be matched.

Busy Enter now queues ordinary prompts in a durable per-thread FIFO, with compact Edit/Remove cards above the composer and explicit Pause/Resume/Send next controls. A companion-owned worker drains all resumed queues, including unselected threads and disconnected clients. The per-queue Continue when disconnected setting defaults ON; turn it OFF to retain connected-client heartbeat gating. Queues restart paused (including existing queues after upgrade: Resume once) and never steer or interrupt. Commands cannot be queued. See [queue behavior and limitations](docs/queue.md).

No live prompts were injected during implementation tests. See `docs/guarded-submission.md` for the unresolved strict-safety boundary.

## Planning

- `docs/requirements.md`: confirmed requirements versus proposals
- `docs/prototype-plan.md`: Windows-first plan, then iPhone with GitHub macOS builds
- `docs/integration-findings.md`: verified interfaces and open safety gaps
