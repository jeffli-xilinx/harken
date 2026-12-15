# Harken prototype plan

Status: Proposed plan, 2026-12-14. Planning only; no implementation or live-session testing authorized by this document.

## Goal

Delivery order: Windows 11 app first, then iPhone. Validate the shared session/control/transport functionality on Windows before investing in mobile-specific implementation. T3 Code's GUI, particularly project and thread management, is the design reference; this does not select its code or runtime as a dependency.

First demonstrate a terminal-to-Windows-to-terminal workflow against an existing Claude Code session on the VDI, then repeat on iPhone:

1. Work normally in the original Herdr pane.
2. Open Harken on Windows 11, browse projects/threads, select the existing session, and see recent exchanges.
3. Send a prompt from Windows and see the prompt and response in the original pane as they happen.
4. Interrupt connectivity or suspend/resume Windows, then recover automatically to the same session.
5. After Windows acceptance, repeat the workflow on iPhone, including phone sleep and network changes.
6. Continue in the terminal with no separate agent conversation created.

The prototype validates connectivity and session integration first. Voice remains a product requirement, but recognition-provider selection and voice implementation follow these gates.

## Confirmed scope and proposed defaults

Confirmed:

- Windows 11 is the first working app milestone; iPhone is the subsequent client and first phone platform.
- T3 Code-like project/thread organization is required. Exact actions such as create, rename, archive, and delete still need definition; do not assume permission to mutate underlying sessions.
- Use GitHub Actions hosted macOS runners for Apple builds and simulator tests.
- Built-in port forwarding with automatic recovery; no separately maintained Termius tunnel.
- Recent exchanges are sufficient on the phone; no generated catch-up summary needed.
- Phone interactions appear live in the original Herdr pane, which remains the full session view.
- Existing-session attachment, not a second agent or copied conversation.
- Herdr independence remains a product requirement.

Proposed prototype defaults, not new product commitments:

- One user, one VDI host, and one controlling client at a time. Start transport tests with one selected session; validate project/thread navigation with multiple explicitly designated test sessions before Windows acceptance.
- Windows desktop shell with a web-rendered GUI, evaluating Tauri/WebView2 first for footprint and React/TypeScript for the project/thread UI. This is a candidate stack, not a dependency decision; validate SSH, packaging, and build feasibility before selecting it.
- Later native SwiftUI iPhone client, subject to an SSH-library and device-build feasibility check. Reuse the host protocol and acceptance tests rather than assuming desktop UI code must be shared.
- A user-owned host Harken server bound only to host loopback.
- An in-app SSH connection forwarding a device-local endpoint to the Harken server, over the user's existing VPN when required.
- Last 20 user/assistant exchanges initially, with a payload-size bound and clear indication when an exchange is partial. Keep an in-progress response visible.
- No cloud relay, separate model API, generated summaries, or audio upload in this prototype.
- Plain text and code-block presentation first, not a full IDE or terminal replacement.

These choices are candidates to validate, not claims about existing Herdr or Claude Code capabilities.

## CLI/model selection scope update

- The user now requires selectable CLIs (Claude Code, Codex, extensible to others) and models, using T3 Code's interaction style. This supersedes the initial Claude-only product scope, not the current adapter's implementation limits.
- Reuse assessment is recorded in docs/t3-code-reuse.md against a pinned upstream source commit and actual root MIT license. The user subsequently requested close UI fidelity, not a loose interpretation. Adapt the searchable two-column provider/model picker, compact project/thread sidebar, and composer layout while keeping Harken branding and same-session semantics. Retain notices for reused source; do not import T3's process-owning runtime merely to reuse presentation.
- Add capability-driven CLI/model metadata and selectors. For existing threads the CLI is attached identity, not a freely interchangeable runtime. A CLI change must select another session or enter a separately defined new-session flow, never silently replace the running agent.
- Model switching requires verified current state and safe CLI-specific control; unknown state or unsupported control stays explicitly unavailable.
- Codex discovery/transcripts/control need their own adapter and validation; generalizing labels alone does not implement support.
- Preserve a manually started Harken server and existing VDI-first workflow. No implicit agent launches or provider credentials requested merely to populate the UI.

## Existing-session discovery clarification

- An already-running Herdr server on the VDI is the user's starting point. Automatic Harken server startup is not required; discovery must not implicitly start servers or agents.
- Replace the current preview's manually supplied UUID workflow with GUI discovery of the authenticated user's running Herdr servers and Claude sessions, followed by explicit session selection/access approval.
- Include non-Herdr Claude processes in discovery where identity can be verified, marking their actual read/control capabilities. Discoverability does not establish a safe control channel.
- Keep the Harken server manually started. Its read-only discovery metadata should support selection without exposing all transcripts; selecting a session must use a verified identity and an authenticated, explicitly authorized access mechanism.

## Architecture boundaries

The proposed path is: Windows client (later iPhone client) -> app-managed SSH forwarding -> loopback-only host Harken server -> adapter for the existing live session and its transcript.

Project/thread organization is client presentation over verified host/session identities. Keep display names separate from routing IDs. Switching threads must not retarget an in-flight submission or carry a draft into another session.

- The original Claude Code process remains the only agent runtime.
- The host Harken server handles verified session identity, bounded recent-history reads, event delivery, and guarded input routing.
- The first adapter targets Herdr because that is the user's current workflow. A separate adapter boundary prevents the client and transport from depending on Herdr-specific identifiers.
- Transcript reading alone is not a control channel. No input path is selected until tested against the real session integration.
- Do not use an Agent SDK resume call or a new API conversation as a substitute for attaching to the original running process.
- A read-only transcript is not permission to edit transcript files. Never manufacture history by appending to them.
- Do not scrape terminal pixels as the primary structured conversation source. Investigate supported interfaces and local metadata first.

## Phase 0: Read-only integration and build investigation

Tasks:

- Identify the installed Herdr and Claude Code versions and inspect documented/local read-only interfaces.
- Establish how a Herdr pane maps to a running process and exact conversation identity. Names and working directories alone are insufficient identifiers.
- Determine whether there is a supported input channel and whether it reliably distinguishes idle input from approvals, menus, active processing, and terminal drafts.
- Determine the available transcript/event format and whether it exposes partial output or only completed messages. Document any fidelity limits.
- Check whether the terminal actually preserves full conversation access across long use, scrollback limits, and TUI redraws. Do not promise literal unlimited terminal scrollback if it does not.
- Identify changes required for an already-running session versus newly launched sessions; do not silently require a restart.
- Check candidate iOS SSH libraries for forwarding support, host-key verification, license, maintenance, and device compatibility before choosing a dependency.
- Verify the candidate Windows stack's build/package route and availability of a real Windows 11 test machine. Use GitHub Actions Windows runners for repeatable desktop build/test artifacts; functional reconnect and GUI acceptance also run on real Windows.
- Plan GitHub Actions hosted macOS/Xcode builds and simulator tests for the later iPhone phase. Confirm the runner/Xcode versions when implementing, restrict signing secrets to trusted jobs, and use manual dispatch/path filters initially to control private-repo macOS usage.
- For physical iPhone delivery, establish Apple signing/provisioning and a TestFlight route. GitHub-hosted builds remove the personal-Mac build prerequisite, not the need for real-iPhone validation.
- Confirm the actual SSH/VPN route and authentication requirements, including any jump host or MFA constraints, without collecting credentials in chat.

Deliverable: docs/integration-findings.md with evidence, supported states, limitations, and a go/no-go decision for each essential capability.

Gate A:

- An exact live-session identity and safe input/control route are demonstrated to exist or are scoped for a controlled test.
- If reliable control or identity cannot be established, stop and revise the adapter design before building the client.
- Any unsupported existing-session cases are explicit; Herdr-first is not evidence that arbitrary plain-terminal attachment works.

## Phase 1: Host Harken server and same-session vertical slice

Tasks:

- Select a minimal host implementation language after inspecting available integration libraries; do not add a model dependency.
- Expose only session listing/selection, bounded recent history, resumable events, and prompt submission for the prototype.
- Use a stable session identity plus a process/attachment generation. Revalidate the binding before every submission; a reused pane must not receive input intended for an earlier session.
- Assign stable event IDs and resume cursors. Reconnecting clients receive missed events or an explicit cursor-expired response followed by a fresh bounded snapshot.
- Track request IDs and durable submission states across Harken server restarts. Distinguish received, submitted, observed in transcript, rejected, and delivery-unknown.
- Never automatically replay a prompt whose delivery is uncertain. A transport acknowledgment is not proof that the terminal accepted a prompt, and a lost acknowledgment must not cause duplicate execution.
- Reject unsupported interactive states rather than typing into approvals or merging with an existing terminal draft. If safe-state detection is unreliable, keep phone submission disabled pending a better control path.
- Leave approvals in the original terminal for this prototype and clearly show that state on the phone. Do not automatically approve anything.
- Preserve the original process, terminal operation, and underlying history.

Controlled test, on an explicitly designated disposable session:

- Submit terminal-originated and Harken server-originated prompts in turn.
- Verify both directions use the same live process/conversation and appear in the original pane.
- Exercise busy state, terminal draft, pending approval, session exit, and reused pane.
- Verify independent terminal input is not overwritten. If atomic arbitration is not possible, document and enforce the narrower safe operating mode rather than claiming concurrent writes are safe.

Gate B: bidirectional same-session behavior works, or unsupported states fail closed without altering the original session.

## Phase 2: Windows 11 app and core workflow

Tasks:

- Build a desktop app with a T3 Code-inspired project sidebar, threads grouped by project, and a selected-thread conversation/composer. Do not copy branding or assume reuse of T3 Code source.
- Start with discovery, grouping, selection, and clear active/ended/disconnected states. Define create/rename/archive semantics separately before adding actions that could alter actual sessions.
- Display bounded recent exchanges, code blocks, current activity, connection state, and prompt delivery state.
- Integrate app-owned SSH forwarding and recovery; no external Termius dependency. Apply the same host-key verification, Harken server authentication, endpoint restrictions, and delivery-uncertainty safeguards specified for iPhone below.
- Protect desktop credentials with Windows credential protection, never frontend web storage or logs. Expose narrowly scoped bridge commands to the web UI; never a generic shell/SSH execution API.
- Keep drafts scoped to verified thread identity. Reconnect and thread switching must not send drafts, replay uncertain submissions, or route input to another pane.
- Recover after app reopen, host connection interruption, and Windows sleep/resume. Treat VPN readiness separately from application recovery.
- Build/test/package with GitHub Actions Windows runners and validate the actual app on Windows 11. A successful cross-build is not GUI acceptance.

Gate C: project/thread navigation and terminal -> Windows -> terminal interaction work on real Windows 11, with automatic tunnel recovery and no separate agent runtime. Run the shared acceptance matrix below with Windows substituted for phone; additionally verify switching between two designated threads never crosses messages or drafts.

## Phase 3: iPhone connection slice (after Windows acceptance)

Tasks:

- Create the smallest native app with host profile, connect/disconnect, verified session identity, recent exchanges, prompt composer, and visible connection/submission state.
- Manage SSH forwarding inside the app; do not shell out to Termius or require a separately running phone tunnel.
- Store private keys or tokens in iOS Keychain. Verify and pin SSH host keys using a trusted fingerprint; changed keys block connection until explicitly resolved.
- Keep any device-local listener loopback-only. Restrict the tunnel to the intended Harken server endpoint, not general network forwarding.
- Authenticate the client to the Harken server as well as to SSH; local host users must not gain control merely because the service is loopback-bound. Protect any Harken server credential/state with user-only permissions.
- Use a bounded connection state machine: disconnected, connecting, authenticating, syncing, connected, reconnecting, needs-user-action.
- Retry transient failures with backoff and jitter, promptly retry on foregrounding or a usable network change, and stop unattended retry on host-key or authentication failures.
- Treat VPN availability separately: Harken can reconnect after the VPN is available, but does not promise to configure or silently reconnect a corporate VPN.
- On iOS suspension, assume sockets can die. On foregrounding, probe/rebuild forwarding, verify session identity, then resume events before enabling send.
- Preserve an unsent draft locally using protected app storage. Never send a draft or delivery-unknown prompt automatically during reconnection.

- Add GitHub Actions hosted macOS jobs to compile with Xcode and run simulator tests. Produce signed builds and upload to TestFlight only after signing setup and explicit distribution authorization; never expose signing credentials to untrusted pull-request code.

Gate D: on a real iPhone, routine tunnel recovery needs no manual refresh after connectivity returns. Continuous execution while suspended is not a requirement or a claimed capability.

## Phase 4: End-to-end acceptance and lightweight baseline

Run the following on a designated test session before normal daily use:

| Scenario | Required outcome |
| --- | --- |
| Initial connection | Existing session selected with verified host/project/identity; recent exchanges displayed |
| Phone prompt | Prompt and response visible live in the original Herdr pane |
| Terminal prompt | New exchange appears on the connected phone without manual refresh |
| Phone sleep and reopen | Automatic reconnect and catch-up; same session; draft preserved |
| Wi-Fi/cellular transition | Recover once VPN and SSH reachability return; no manual tunnel reset |
| VPN interruption | Visible offline state; recover when VPN returns; no silent sends |
| Disconnect during submission | No automatic duplicate submission; unknown delivery is shown explicitly |
| Harken server restart | Identity and cursor resynchronization; uncertain requests are not replayed |
| Terminal draft or approval | Phone send blocked safely; no overwritten input or accidental approval |
| Session exit or pane reuse | Explicit stale/ended state; never silently attach or send to another session |
| Long session | Phone loads only bounded recent content; original history is not modified or discarded |
| Wrong credentials/host key | Connection fails safely; no bypass or retry storm |

Measure rather than guess:

- Foreground reconnect and recent-history load latency, with VPN-ready time separated from app recovery time.
- Host idle CPU/RAM, active CPU/RAM, event bandwidth, and iPhone energy behavior.
- Message visibility delay and any missing partial-output fidelity.
- Duplicate submissions, wrong-session deliveries, and damaged terminal drafts: zero tolerated in the acceptance run.

Proposed usability target: show recent history within 3 seconds on an already reachable host; restore usable connection within 5 seconds of foregrounding with VPN/network ready. These are initial test targets, not established performance guarantees.

Gate E: Windows passes first, then iPhone passes the corresponding terminal -> client -> terminal round trip, including sleep/reconnect, without manual tunnel refresh or a second agent session. Project/thread navigation remains coherent across clients.

## Deferred until the connection prototype passes

- Accent/jargon-aware dictation evaluation and provider choice.
- Response read-back and playback controls.
- Graphical approval handling and full terminal fallback.
- Multiple hosts, multiple simultaneous clients, and production distribution.
- Non-Herdr adapter implementation, while retaining the architectural boundary and requirement.
- Advanced diffs, file browsing, notifications, and background audio.

## Execution boundaries and next step

This plan does not create cloud services, open network ports externally, install launch daemons, alter SSH/VPN settings, access unrelated sessions, submit test prompts, or publish anything.

Next implementation step: Phase 0, starting with read-only local integration discovery and the Windows stack/build check. Obtain an explicit designated test session before input injection. Windows acceptance requires real Windows 11 execution. Later iPhone builds use GitHub Actions macOS runners; physical-device validation requires signing/distribution setup and access to the iPhone, not a personal Mac. Report blockers rather than substituting build-only or simulator-only evidence.
