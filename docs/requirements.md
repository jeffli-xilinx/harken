# Harken requirements

Status: Initial draft, 2026-12-14. This captures the discussion so far; it is not a complete specification. Confirmed requirements are separated from proposals and unresolved details.

## 1. Purpose

Harken is a lightweight graphical Harken server for existing Claude Code sessions running on a host. It provides another presentation of the same work, rather than requiring a separate coding environment or moving work out of the terminal.

The name reflects listening closely, especially understanding the user's speech and technical vocabulary.

## 2. Confirmed requirements

### R1. Existing-session access

- Work with existing Claude Code sessions running on a host.
- Do not require Herdr. A session running in a Herdr pane is one supported use case, not the defining dependency.
- Present the same underlying session, not a second agent or an independently copied conversation.
- Preserve the ability to work directly in the original terminal.

### R2. Graphical presentation

- Provide a graphical experience in the direction of T3 Code, rather than only embedding a raw terminal.
- Remain lightweight. The user found T3 Code too heavyweight; the specific causes and measurable resource budgets remain to be defined.
- Support a custom workflow rather than assuming Ovis's feature set is sufficient.
- Keep the GUI as close to T3 Code as possible, not merely loosely inspired by it. The user likes its project and thread management and wants those organizational capabilities in Harken.
- Match T3 Code's layout, spacing, sidebar/thread organization, composer, and searchable provider/model picker interactions where applicable. Do not substitute plain native dropdowns for its picker design.
- Use one compact oval composer with a single-line input by default and icon-only controls across browser, desktop, and mobile. Grow longer drafts only as needed within a bounded height. Preserve accessible names, touch targets, and active/busy/error state feedback without persistent multi-row control labels. Keep settings in the popup, not the header/composer.
- Prefer extracting reusable T3 UI code with license attribution over independently redesigning equivalent controls. Keep Harken branding and the same-live-session integration; visual fidelity does not authorize adopting a replacement agent runtime.
- Represent unsupported operations through disabled controls and clear explanations while preserving the familiar layout. Do not show invented selectable models or imply unimplemented provider support.
- Project/thread organization must still refer to the same underlying sessions, not introduce independently copied agent conversations.
- Provide a searchable thread switcher using Mod+Shift+K in browsers and additionally Mod+K in desktop. A numeric-only query selects the exact displayed thread number, including numbers beyond nine; title/project searches remain available.
- Freeze the displayed number-to-session mapping while the switcher is open, revalidate the target identity before selection, and preserve drafts when switching.
- Match T3's desktop MRU thread navigation: Ctrl+Tab toggles the last threads, holding Ctrl cycles a frozen recent list, Ctrl+Shift+Tab reverses, modifier release commits, and Escape cancels. Offer Alt+Q / Alt+Shift+Q in browsers without capturing browser Ctrl+Tab. Keep recency per endpoint and page lifetime, independent of sidebar filters/order; reject stale IDs, preserve drafts, and focus the composer after selection.
- Allow users to reorder threads with desktop dragging and touch-accessible move controls. Persist custom order per connected host; visible numbering and numbered navigation must follow that order. Reordering a filtered subset must not discard or reorder hidden threads unexpectedly.
- Support pasting a screenshot into the composer with a removable preview and image-picker fallback. Use a bounded, validated private host upload and a same-session prompt file reference where native attachment input is unavailable; do not claim inline multimodal delivery.
- Preserve screenshot references with queued prompts, bind uploads to the selected session, and do not auto-submit on paste or change models automatically. Agent image-reading permissions and model vision support still apply.
- While an agent is working and the composer is empty, replace Send with a square Stop agent control. With a draft or screenshot, retain Send/Queue and offer Stop agent under More. An explicit stop pauses Harken queues, verifies identity, and sends one Escape without retry or claiming cancellation completed. Keyboard Escape and local voice Stop must not become remote interrupts.
- Detailed remaining management actions and code/diff features are not yet specified.

### R3. Voice input that works for the user

- Accommodate the user's accent without requiring them to change how they naturally speak.
- Handle technical jargon, acronyms, and context much better than the dictation tools they have tried.
- Evaluate accuracy on the user's actual technical voice prompts, not just generic speech benchmarks.
- Reduce the effort of turning spoken intent into a correct prompt.
- Do not claim perfect transcription: the user has not found any existing tool that transcribes their prompts with 100% accuracy.

### R3a. API dictation evaluation

- Paid speech APIs are acceptable; provide a provider abstraction rather than require only local models.
- Support a free local inference option before requiring cloud API keys. Initial CPU baseline is faster-whisper with a predownloaded Whisper English model; assess actual accent/technical-term accuracy before selecting a production default.
- Also support comparing OpenAI transcription and Deepgram using the same consented recordings, with optional vocabulary hints on/off.
- Explicitly show when transcription uploads audio and vocabulary to a paid provider. Keys stay in the Harken server/native backend, never browser JavaScript or browser storage.
- Use T3-style composer-integrated dictation: mic toggle, visible recording/transcribing state, elapsed recording time, Mod+Shift+D toggle, and Escape to discard recording. Keep provider/vocabulary/comparison settings out of the primary composer flow.
- After informed provider consent, stopping dictation transcribes and fills the captured thread's draft; it must never automatically submit or queue an agent prompt. If the selected session changed, retain a reviewable result instead of inserting into the wrong thread.
- Keep recordings/results reviewable and advanced same-clip comparisons available; cloud-paid calls remain explicit and disclosed.
- Initial trial uses user-entered vocabulary only, not automatic upload of session history or project files. Adaptive vocabulary/correction learning remains subsequent work.
- No implementation tests should send real audio to providers or incur transcription charges without a deliberate user action.

### R4. Voice output

- Include read-back of agent responses.
- Dictation and read-back are core cross-client capabilities, including the Windows desktop app, browser, and eventual iPhone client, not optional browser-only extras. Use the same Harken server speech backend and equivalent controls where possible; document actual platform permission/runtime limits and verify each client rather than advertising unsupported parity.
- Provide per-response read-aloud, global Stop, and optional automatic reading of newly completed assistant text; skip code/tool logs by default and never read historical messages on enable/load.
- Prefer local browser voices and expose unavailable voice support explicitly. Do not silently route response text to cloud TTS.

### R4a. Opt-in hands-free loop

- Browser-session opt-in enables local-provider voice-activity detection, automatic utterance transcription into drafts, and exact standalone voice commands: 'submit message', 'discard', and 'stop listening'. No wake phrase is required. 'send it', partial phrases, and commands prefixed with 'Hey Harken' or 'Okay Buddy' do not trigger actions.
- Silence alone ends recording, not agent submission. Only an exact recognized send command may submit the captured same-thread ordinary draft through existing sending/queue safeguards.
- Pause microphone listening during read-back and resume only while the same hands-free session/thread is still active. Stop/Escape must prevent late callbacks from restarting capture or submitting. Keep the microphone Stop control usable during startup and transcription; clicking it while hands-free is active turns off the whole loop rather than merely ending a clip.
- Do not voice-automate approvals, slash commands, model changes, or context management. Initial continuous mode uses local STT only to avoid surprise repeated paid calls.
- Speech recognition remains fallible; label the mode and current listening/transcribing/speaking state. Do not claim reliable background or locked-phone operation.

### R5. Remote access

- Support access over a VPN to the host running the session.
- Account for browser microphone security requirements if a browser client is selected; a VPN alone does not make plain HTTP a secure browser context.
- A hosted relay is not a confirmed requirement.
- Support mobile-browser access through a VPN-reachable authenticated HTTPS reverse proxy while keeping the Harken server loopback-only. Require an explicit trusted public origin for browser mutations; never infer trust from arbitrary Host/forwarded headers.
- Microphone use requires a trusted secure context and platform permission. TLS deployment, VPN DNS/routing, and real iPhone testing remain environment-specific; no claim of background/locked-phone voice reliability.

### R6. Built-in port forwarding and automatic reconnection

- Current pain point: the user accesses T3 Code through port forwarding in Termius and must manually refresh the forwarding almost every time they use it.
- Harken must manage port forwarding itself rather than require a separately maintained Termius tunnel.
- Automatically refresh or re-establish forwarding when it becomes stale or disconnects, without routine manual intervention.
- Reconnect the GUI to the same underlying session after forwarding is restored; do not start a replacement agent session.
- The first phone client targets iPhone (iOS).
- Native versus browser-based implementation, forwarding protocol, authentication, and reconnect timing remain to be specified.
- iOS background-execution constraints must be accounted for; continuous background tunnel operation is not yet established as feasible.

### R7. Context-focused terminal-to-phone handoff

- The user may work in terminal-based Herdr sessions on a VDI for an entire day, with extensive interaction, before switching to their phone.
- On the phone, provide the context of what they were last working on without requiring them to load or read the entire day's conversation.
- This is a presentation/handoff requirement: preserve the same underlying session and its context rather than clearing, compacting, or replacing it just to simplify the phone view.
- Show recent exchanges on the phone; a generated catch-up summary is not required. The number of exchanges or size of the recent window remains to be specified.
- Phone-originated interactions, including submitted prompts and resulting agent responses, must also appear in the original Herdr pane on the VDI as they happen, not only after switching back to the VDI.
- The Herdr pane must retain the full session history across terminal and phone use; the phone's limited recent-history view must not limit what appears in the pane.
- Whether and how to retrieve older history on demand on the phone remains to be specified.

### R8a. Visible versions and compatibility

- Show web UI, native client when applicable, server, and protocol versions in Settings/About without consuming permanent phone screen space.
- Detect legacy/mismatched server metadata and report actual/unknown versions plus an actionable install/restart instruction. Do not reduce a version mismatch to a generic connection timeout.
- Compatibility is same major/minor release line plus matching protocol; patch versions may differ (for example, 0.2.0 and 0.2.1). Breaking API changes require a minor-version bump. Display exact versions even when compatible.
- Fail closed for incompatible/unknown/malformed version or protocol combinations; no mutation or queued action should be initiated by an incompatible client. Preserve the distinction between version failure, authentication failure, and SSH failure.

### R8. Windows-first delivery and hosted Apple builds

- Get an app working on Windows 11 first to validate core functionality before moving to iPhone.
- Include project/thread organization, existing-session interaction, and built-in forwarding/reconnection in the Windows prototype.
- iPhone remains the first phone target, but is the second client milestone rather than the first implementation target.
- Use GitHub Actions hosted macOS runners for later Apple/Xcode builds and automated simulator tests; a personal Mac is not a build prerequisite.
- Signed iPhone distribution requires Apple signing/provisioning setup; real-device testing is still required for sleep, VPN, and network recovery.

### R9. Existing VDI sessions are the starting point

- The user starts from an already-running Herdr server and terminal sessions on the VDI; Harken attaches to that existing work.
- Automatic Harken server startup is not required. Do not launch a Harken server, Herdr server, or agent implicitly as part of discovery.
- The GUI must discover running Herdr servers and their Claude sessions on the connected VDI, rather than requiring users to enter each Claude session UUID manually.
- Also discover running Claude Code sessions outside Herdr where possible; distinguish discoverable/readable sessions from those with a supported control path. Plain-terminal attachment remains an unresolved integration capability, not assumed equivalent to Herdr.
- Discovery is limited to sessions accessible to the authenticated user; it does not authorize reading every discovered transcript or sending input. Present selection/access controls and clearly mark unsupported sessions.

### R10a. Coordinated live-session submission

- User approved enabling submission for live sessions without a disposable-session test on 2026-12-14, accepting the current integration's residual races.
- Present this as coordinated control, not atomic safe submission. The user must not type in or replace the same terminal pane during GUI submission.
- Require explicit Harken server opt-in; read-only remains available. Preserve exact session identity checks, busy/blocked rejection, durable request deduplication, and no automatic resend on uncertainty.
- Do not interpret this approval as permission for the implementation agent to inject arbitrary test prompts into live sessions, approve tools, change models, interrupt work, or bypass permission prompts.

### R10e. Ambiguous delivery reconciliation

- Current policy supersedes the initial manual-resolution proposal: automatically discard unconfirmed receipt notifications after 30 seconds, unblock sending, and never retry the old request.
- Discarding is not proof of delivery failure, receipt, or completion. Keep request IDs/digests to prevent replay.
- No mandatory review dialog is exposed. Background queues retain identity and working/idle checks, but receipt expiry can release the prior-delivery gate without confirmed receipt; document this accepted best-effort behavior.

### R10b. Explicit session clear

- Support exact `/clear` for an attached live Claude session through coordinated mode.
- Typed exact `/clear` sends without an additional confirmation, per the revised user preference. Existing idle/identity/no-retry checks remain; hands-free sending of slash commands stays blocked.
- Do not delete transcript files or Harken's durable submission journal. Preserve historical records where the underlying CLI does so; clearing context is not deleting history.
- `/clear` clears context only in the existing CLI. Keep the Harken thread, number, saved order, draft, and already displayed history stable without user rebinding.
- Track an expected clear-induced conversation-ID transition separately from Harken's thread identity. Preserve pane/terminal validation; unrelated process replacements must not silently inherit the thread. Never replay the clear or a previous prompt.

### R10c. Explicit context compaction

- Support exact argument-free `/compact` in coordinated mode with a separate per-action confirmation explaining context compression.
- Preserve transcript files and submission history. Receipt is not completion; compaction can take time, and the UI must not claim success solely from command delivery.
- Editing the command, canceling, or changing threads invalidates confirmation. Do not automatically retry an uncertain compaction command.

### R10d. Future-turn prompt queue

- Provide a persistent per-thread FIFO queue for ordinary prompts, with compact T3-like cards above the composer and Edit, Remove, Send next, Pause, and Resume controls.
- Enter while a session is busy queues a future turn; it must not steer or interrupt the running turn.
- Automatically dispatch only to the pinned same session when idle and prior delivery is confirmed. Pause for approval/blocked state, connection loss, uncertain delivery, or changed identity.
- Exclude slash commands from the queue; context/session-changing commands remain explicit actions.
- Store queue state in the Harken server's existing private scratch-backed journal. Recover queues paused after Harken server restart until explicit Resume.
- Revised policy: resumed queues can drain on the Harken server independently of selected browser thread or client connectivity, with an explicit per-queue background-drain setting. Browser disconnect alone must not pause queues configured to continue. Existing paused queues require Resume; never silently replay them.
- Preserve durable at-most-once dispatch accounting and existing coordinated-control warnings; queueing does not remove underlying terminal draft/input races.

### R10. Selectable CLI and model

- Support selectable coding CLIs, including Claude Code and Codex, with an extensible provider/adapter boundary for others.
- Provide CLI and model selectors in the style of T3 Code rather than inventing a different interaction pattern.
- Populate model choices from the selected CLI's supported/configured capabilities where available; do not assume every CLI supports every model or hard-code a universal model list.
- For an attached running session, display its actual CLI and current model when verifiable. Show unknown/unavailable explicitly rather than a guessed default.
- Selecting another CLI must not silently replace, restart, or fork the attached session. Distinguish selecting an existing session from starting a new one; new-session launch behavior remains to be specified.
- Model switching is required, not just display: selecting a supported model must change the model used by subsequent turns of the same running session without restarting or forking it.
- Distinguish the requested/configured model from the last response's reported model. Show pending, confirmed, failed, and unverified changes explicitly; do not label a request confirmed merely because input was delivered.
- Discover switchable models per CLI and configured provider; transcript model IDs alone are not a supported-model catalog.
- Implement a dedicated validated model-change operation, not arbitrary slash-command submission. Prefer structured CLI control. Any coordinated terminal-command fallback must retain the live-mode acknowledgment, identity/idle checks, durable no-retry tracking, and explicit residual draft/input-race warning. Do not operate while approval/menu/busy state is present.
- Verify each CLI's switching semantics before enabling it. Changing the GUI selection alone must never imply the running model changed.
- Evaluate reuse of T3 Code's components, interaction patterns, and provider integrations with license/version checks before implementing equivalents. Reuse must preserve Harken's same-live-session and terminal-history requirements.
- This expands the earlier Claude-only scope. It does not establish that Codex discovery, transcript access, or safe control is already implemented.

## 3. Proposed behavior, not yet approved

### P1. Context-aware voice pipeline

- Provide relevant project vocabulary to the speech recognizer when supported.
- Use the selected session's context to propose corrections for ambiguous technical terms.
- Preserve the raw transcript separately from any context-assisted rewrite.
- Highlight proposed corrections and allow review before sending.
- Support fast corrections, including spelling a term or replacing a phrase without repeating the full prompt.
- Learn from accepted corrections, with vocabulary scoped appropriately to a project or user.

### P2. Protect intent

- Never silently reinterpret negations, numbers, paths, command flags, or action boundaries.
- Distinguish a faithful transcription from a suggested rewrite.
- Do not automatically submit a voice prompt merely because transcription has completed.
- Do not treat a fluent rewrite as proof that the user's meaning was preserved.

### P3. Session UI

- List available sessions and clearly identify their host, project, and live state where discoverable.
- Render structured conversation messages and tool activity.
- Offer terminal access or a clear fallback for interactions that cannot be represented safely in the GUI.
- Keep the GUI synchronized when the user interacts through the original terminal.

### P4. Read-back defaults

- Start with a read-aloud button on each final assistant response.
- Optionally read new final responses automatically for the selected session.
- Avoid speaking streamed fragments, tool logs, and code blocks by default.
- Provide stop and mute controls.

## 4. Integration questions to resolve

- Windows 11 is the first app target, followed by iPhone. Which additional host operating systems must be supported beyond the current VDI?
- Which desktop implementation best meets the Windows-first requirements while preserving a reusable host protocol for iPhone?
- How will Harken discover sessions and associate each live process or terminal with its transcript?
- What access is available for sessions launched outside Herdr, including plain terminals and other multiplexers?
- What is the input/control interface for an already-running session? Transcript access alone does not establish an interactive control channel.
- What happens after /clear, resume, compaction, terminal disconnect, or process restart?
- How are approvals and interactive questions represented without answering the wrong prompt?
- How should simultaneous terminal and GUI input behave?
- Are multiple hosts and multiple connected clients needed in the first release?
- What authentication and transport protections are required?
- May audio, transcripts, or project context be sent to cloud providers? Which providers are acceptable?
- What may be stored, where, and for how long? Include audio, transcripts, correction history, and credentials.
- Does 'lightweight' primarily mean low CPU/RAM, simple setup, minimal UI, minimal workflow disruption, or all of these?
- Which T3 Code features should be retained, and which made it feel heavyweight?
- Which additional requirements motivated building Harken instead of adopting Ovis?

## 5. Proposed validation before a full build

### Voice feasibility

- Assemble a consented sample set of the user's real technical prompts, with corrected reference text.
- Include acronyms, names, paths, flags, numbers, negations, and mixed technical language.
- Compare raw speech recognition with vocabulary hints and context-assisted correction.
- Measure correction time, editing effort, meaning-changing errors, and latency, not just fluent-looking output.
- Agree on acceptance thresholds after establishing the baseline.

### Same-session feasibility

- Attach to an existing session without starting a second agent.
- Observe terminal-originated messages in Harken and Harken-originated messages in the same session.
- Verify identity and behavior across session lifecycle changes.
- Demonstrate safe behavior for unsupported interactive states and simultaneous input.
- Verify VPN access and, if browser-based, microphone access under the chosen deployment method.

## 6. Not committed for the first release

- A replacement terminal multiplexer or agent runtime.
- A full IDE or a complete T3 Code clone.
- Arbitrary CLI support beyond the initial Claude Code/Codex targets; additional adapters are capability-dependent.
- Hosted relay infrastructure or public internet exposure.
- Fully hands-free operation or automatic voice-prompt submission.
- Any particular speech provider, frontend framework, or session bridge implementation.

## 7. Next requirements pass

Collect the remaining workflow requirements before choosing architecture or estimating implementation effort. Prioritize the user's actual pain points; do not assume that adding dictation and read-aloud to an existing UI is sufficient.
