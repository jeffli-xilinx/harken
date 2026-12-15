# Prototype integration findings

Date: 2026-12-14. Initial read-only investigation, not a completed feasibility certification.

## Decision

Proceed with a read-only Windows vertical slice: discover sessions, group by project, select a thread, and display recent exchanges. Do not enable general prompt submission yet. The installed Herdr control surface lacks two safeguards required by the plan: atomic expected-session submission and structured terminal-draft state.

No test prompts, bindings, session lifecycle changes, installs, network listeners, SSH connections, or GitHub workflow executions were performed.

## Evidence and limitations

| Area | Evidence | Result |
| --- | --- | --- |
| Installed versions | Local version commands | Herdr 0.8.0; Claude Code 2.1.346 |
| Session discovery | Local session list and agent list | Running named servers are discoverable; agents expose pane ID, terminal ID, Claude session ID, cwd, status, and display title |
| This session's identity | Filtered interpretation of discovery metadata | Current Harken session maps to a specific pane, terminal, and Claude ID; identities deliberately omitted from this document |
| Prompt interface | Installed bundled API schema, AgentPromptParams; agent prompt help | Parameters are target, text, and optional wait; no expected-session, draft guard, or idempotency key |
| Completion semantics | Local prompt command help | Wait observes state changes, not a correlated conversation turn; already-working turns can satisfy a wait |
| Existing relay | Read local herdr-remote SKILL.md and controller.py lines 17-134 | Pins pane/terminal/Claude identity, locates transcript by exact Claude ID, checks inode/offset and message ancestry; useful reference, not an atomic control implementation |
| Transcript availability | Read only this session's JSONL structure using jq | User/assistant records with UUIDs, parent UUIDs, and content-block types exist; tool results are also user records and must not be displayed as ordinary human prompts |
| Event contract | Installed bundled schema | Subscription types include pane lifecycle and agent-status events; no demonstrated durable replay cursor or structured assistant token stream |
| Local development tools | Executable lookup | Node available; cargo/rustc not found on PATH; no Windows build or runtime test performed |

Raw discovery output included other agents' metadata; no other agents' transcripts were opened, and their identifiers/content are not copied here.

## Same-session control: blocker

The local relay documentation explicitly states that draft detection and atomic expected-session submission are absent. The installed prompt schema independently confirms the absence of an expected-session field. A check immediately before send reduces but cannot remove the pane-replacement race. Agent idle/done status does not establish that the terminal input box is empty.

Consequences:

- General-purpose remote submission fails Gate A for the strict safety requirements.
- Do not claim a desktop lock excludes terminal typing; a Harken server-only lock cannot enforce that.
- Request IDs can prevent a Harken server from knowingly retrying, but cannot supply exactly-once semantics across an ambiguous external send.
- Do not substitute raw keystrokes, terminal clearing, a resumed second agent, or transcript writes.

Paths forward:

1. Preferred: investigate a server-side guarded operation and a supported way to observe/control the actual agent input state. Requires further integration work; not established here.
2. A disposable-session experiment may use explicitly coordinated exclusive control, with the user not typing or changing pane lifecycle during the experiment. This is a narrower operating mode, not proof of safe concurrent terminal/GUI use. It needs an explicitly designated session before sending.
3. Until then, keep send disabled and build the useful read-only project/thread view.

Non-Herdr attachment is still unverified. Transcript discovery alone does not solve that requirement.

## Transcript and live-update approach

Proposed host implementation: a small Python Harken server, using the required harken-dev environment for development and tests. Python's standard library is sufficient for initial read-only subprocess discovery, JSONL parsing, and HTTP polling. Select a maintained HTTP/WebSocket library only if the protocol needs it; no model API is required.

- Treat transcript files as private, read-only, version-dependent local integration data, not a stable public API.
- Start with only explicitly selected/allowlisted sessions. Never return raw transcript files or arbitrary paths.
- Expose normalized user/assistant text and minimal tool activity; filter sidechains, internal records, and tool-result user blocks appropriately.
- Parse only complete JSONL lines. Test malformed rows, mixed content, compaction, branches, replacement, truncation, /clear, and resume with synthetic fixtures before broad use.
- Inspect parent chains rather than assuming every historical line belongs to the active branch.
- Bound returned history and file-reading cost. A long session should not require rereading the entire file on each poll.
- First use incremental completed-record updates. Token-level streaming is not verified; record the fidelity honestly rather than inferring it from terminal activity events.
- Provide Harken server-owned event IDs/cursors and an explicit snapshot-reset response after an invalid cursor. Do not claim Herdr provides durable replay.

Literal unlimited visible history in the terminal remains unverified. Native session transcript preservation and terminal scrollback/TUI rendering are different properties; Harken must not truncate either to shorten the phone view.

## Recommended Windows stack

Candidate recommendation: Tauri v2 desktop shell, React/TypeScript UI, and a narrow Rust backend bridge. Use the system WebView2 runtime rather than bundling a separate browser engine. This is a documented platform fit, not a measured footprint comparison with T3 Code.

Official Tauri documentation supports Windows development with Microsoft C++ build tools, Rust, and WebView2, and documents GitHub Actions builds and Windows installers. Windows 11 normally includes WebView2; installer behavior still needs validation.

Initial UI:

- Project sidebar grouped by verified host plus canonical project path; do not merge same-named projects across hosts.
- Thread list derived from discovered sessions, with routing identity separate from titles.
- Selected-thread recent conversation and visible connected/stale/ended state.
- Per-thread drafts and a disabled composer explaining the current control limitation.
- No create/delete/archive controls that imply unverified session lifecycle semantics.

Build on GitHub Actions Windows runners. Initially upload workflow artifacts only; do not create public releases or sign/distribute automatically. Pin action versions appropriately during implementation. Linux can develop the UI/Harken server, but does not establish that a Windows installer or GUI works.

## Windows forwarding recommendation

For the first Windows prototype, evaluate an app-managed OpenSSH child process rather than immediately embedding an SSH library. This still meets built-in forwarding: Harken owns startup, health monitoring, recovery, and shutdown; users do not maintain a Termius tunnel.

- Verify Windows OpenSSH availability during setup; it is not yet verified on the target machine.
- Use argument arrays, a loopback-only local forward, strict host-key verification, ExitOnForwardFailure, server-alive probes, and noninteractive authentication backed by a configured key/agent.
- Do not expose arbitrary shell execution through the frontend bridge.
- Recognize that ExitOnForwardFailure detects forward setup failure, not continuing health of the destination service. Add an authenticated Harken server health probe.
- Rebuild the tunnel with bounded backoff after transient failures; stop for authentication/host-key problems. Never replay prompts as part of reconnection.
- Windows key/agent setup, jump-host/MFA requirements, VPN reachability, and sleep recovery are not tested.
- Loopback is not authentication: the Harken server still requires a protected client credential and user-only host state.

This process approach is Windows-specific. iPhone will require an in-process SSH implementation or another explicitly approved transport; do not assume a system ssh executable exists on iOS.

## Apple build route

Use GitHub Actions hosted macOS/Xcode runners for the later iPhone client. Simulator CI and signed device distribution are separate jobs. Signing credentials belong only in trusted, restricted jobs, never pull-request code execution. TestFlight setup, Apple membership, signing, actual runner availability/cost, and real-iPhone validation remain pending. No personal Mac is required for the proposed CI build route, but remote build artifacts do not replace physical-device tests.

## Next implementation increment

1. Add synthetic transcript fixtures and tests for normalization, branch selection, bounded recent history, identity changes, and cursor reset.
2. Implement a read-only, explicitly allowlisted Herdr adapter and Harken server API; default to no external listener and no prompt route.
3. Build the Windows project/thread UI against fixture data, then the Harken server.
4. Add manually triggered GitHub Actions Windows build/test artifact workflow after dependencies are selected. No push or workflow dispatch is authorized by this document.
5. Validate on an explicitly selected Windows 11 machine, then test app-managed SSH recovery.
6. Resolve guarded input before enabling normal sending; use a separately authorized disposable-session experiment only if the user accepts the narrower coordinated mode.

Gate summary: discovery and local transcript availability verified; incremental read-only feasibility supported; safe general sending blocked; Windows build/runtime, network recovery, iOS integration, and arbitrary-terminal attachment not verified.

## Sources and provenance

Local evidence:

- herdr --version; claude --version
- herdr session list; herdr --session main agent list
- herdr agent prompt --help
- herdr api schema --json (request and subscription definitions)
- Local herdr-remote skill and controller.py, read-only inspection
- Structural metadata from this conversation's own transcript, no transcript text copied

External documentation reviewed through search results (not local integration proof):

- https://v2.tauri.app/start/prerequisites/
- https://v2.tauri.app/distribute/pipelines/github/
- https://v2.tauri.app/distribute/windows-installer/
- https://man.openbsd.org/ssh_config
- https://man.openbsd.org/OpenBSD-7.9/ssh.1

No shared codebase notes were available for Harken. Findings about the installed integration came from local CLI/schema/relay/transcript inspection; Windows platform/build and SSH recommendations came from documentation and remain untested here.
