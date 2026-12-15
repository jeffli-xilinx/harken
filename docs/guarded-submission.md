# Guarded submission integration

Status: strict safety remains blocked on the live input boundary, 2026-12-14. The user explicitly accepted coordinated LIVE submission with residual risks on 2026-12-14. The opt-in implementation uses Herdr agent.prompt with preflight identity/status checks and a durable no-retry journal; it does not resolve atomic session/draft races. Implementation tests use synthetic backends, not live prompt injection.

## Verified installed behavior

Herdr 0.8.0's bundled request schema exposes `AgentPromptParams` with `target`, `text`, and optional `wait` only. The built-in skill says `agent prompt` atomically submits text plus encoded Enter respecting bracketed-paste mode. That atomicity prevents splitting those bytes across separate commands; it does not compare an expected session identity or verify an empty Claude input draft.

`AgentInfo` exposes pane ID, terminal ID, Claude session reference, lifecycle status, revisions, `interactive_ready`, and state labels. None is a documented versioned, empty-draft assertion. The full installed request contract contains no draft guard, input lease, expected-session condition, or request idempotency primitive.

Therefore a Harken server-only check followed by `agent prompt` cannot establish the required safety. A Harken server mutex does not serialize local terminal typing, pane reuse, another controller, or the actual agent's input UI state.

## Required backend operation (proposed contract, not an existing API)

A session integration must provide one guarded operation at the process/input-owner boundary:

- Compare expected server generation, terminal/process identity, and Claude conversation identity with the current occupant.
- Reject busy, approval/menu, disconnected, unknown, or nonempty-draft states based on structured agent input state, not screen text heuristics.
- Serialize with terminal-originated input and process/pane lifecycle changes. Reject stale input revision or exclusive-control generation.
- Accept a bounded plain-text prompt as one action, not arbitrary keys, escapes, approval responses, or slash commands in the initial version.
- Associate a request ID with the expected identity and exact payload digest. Reject reuse with different input.
- Persist acceptance/delivery evidence before acknowledging. A request with uncertain outcome must not be automatically replayed after crash or reconnect.
- Return structured rejection, accepted, or delivery-unknown states. Accepted is not proof of completed agent work.

A terminal multiplexer may be able to serialize pane lifecycle and byte input, but it does not necessarily know Claude's actual editor draft or menu state. If it cannot verify those, an agent-supported structured ingress is needed in addition to multiplexer changes.

## Harken responsibilities after a backend exists

- Authenticate and validate a bounded JSON POST; forbid GET mutations and cross-origin access.
- Pin the selected identity and keep drafts scoped to it.
- Use durable request records and per-session pending gates; never automatically retry a submission.
- Keep ambiguous delivery visible across restart and reconnect; require evidence-based reconciliation rather than silently clearing pending state.
- Poll for the matching user message and subsequent response while respecting branch/lifecycle boundaries.
- Keep approvals and unsupported input states in the original terminal until separately implemented.
- Advertise submission availability explicitly; absence or incompatible capability means read-only.

## Validation before enablement

Use synthetic/backend tests first: pane replacement between check/send, draft changes during submission, local typing, approval arrival, disconnect before/after acceptance, duplicate request IDs, crash recovery, and multiple controllers. Then use an explicitly designated disposable live session; no production session injection is needed for initial development.

## Current decision

Strict safe mode must not be advertised merely because a checkbox, repeated identity checks, or terminal screenshot appears safe. Separately, the user approved an explicitly warned coordinated mode: `--enable-send --state-dir <durable-private-directory>` enables the bounded authenticated POST and pending-status endpoints. The browser additionally requires acknowledgment before allowing explicit Send clicks. Read-only remains the default. No existing live session has been sent a test prompt. Implementing or deploying Herdr/Claude input-owner changes requires a supported integration or an available source checkout and a validated contract; neither has been established in this workspace.
