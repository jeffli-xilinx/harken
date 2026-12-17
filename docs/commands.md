# Supported slash commands

Initial allowlist: exactly `/cost` and `/context`, with no arguments, leading/trailing whitespace, or additional lines. These information commands use the existing coordinated submission path, consent, idle/identity rechecks, durable deduplication, and no automatic replay. They do not enable general slash-command forwarding.

Exactly `/clear` (no whitespace or arguments) clears Claude context directly, without a separate confirmation or `confirmed_clear` field. It does not delete transcripts or Harken history. A successful Herdr acknowledgment is reported as `context-clear-requested`, not proof of completion, and does not wait for a transcript receipt. Uncertain dispatch is never replayed.

After an acknowledged Harken `/clear`, Harken follows one session-ID change within 120 seconds only when the same server, pane, terminal, and unique Claude process (PID and Linux process start time) still match. The original Harken thread ID and saved number/order stay unchanged; no manual rebind is needed. Bindings persist across Harken server restarts. A same-process session-ID transition is reported as `context-changed`: `Conversation changed after clear request. Harken history retained; reset completion not independently verified.` A new ID alone is not proof of reset because resuming an existing conversation can also change it. No lifecycle hook is installed in this beta, so no green reset-completion claim is made. The latest clear status is returned separately from ordinary submission status, survives server restarts, and cannot be hidden by a subsequent prompt. Older `context-cleared` journal rows are conservatively migrated to `context-changed`. `/clear` never deletes saved memory files or transcripts. If no transition is observed, the event remains requested/unconfirmed. Unrelated process replacements, ambiguous identities, expired transitions, or unavailable process evidence are not adopted. This continuation applies to clears sent through Harken, not arbitrary external context changes.

The browser retains up to 200 already viewed messages per thread for the current page lifetime, including when the new transcript is initially empty. Reloading the page starts a new view of the active transcript; this is not a permanent transcript archive. Old queued prompts are paused. Explicit Resume can authorize ordinary queued text in the cleared context; queues containing old-session screenshots cannot be retargeted. Old requests and attachments are never replayed automatically.

Exactly `/compact` (no whitespace, arguments, or extra lines) is supported with its own per-action inline confirmation and backend `confirmed_compact: true`. This field cannot confirm `/clear` or accompany any other command; `confirmed_clear` cannot confirm `/compact`. Enter only opens confirmation; repeated Enter never confirms. Cancel, draft edits, thread changes, and connection changes invalidate approval. Compaction compresses agent context, does not delete saved transcripts or history, and may take time. Its confirmation is included in the durable request digest; dispatch is at most once, including after restart or an uncertain response. No automatic retry or rebind occurs.

`/compact` receipt requires a matching argument-free local-command envelope in the original transcript; plain `/compact` text, idle status, context changes, or assistant output do not establish receipt or completion. An observed envelope means receipt only: Harken does not claim compaction succeeded. If no supported envelope is saved, delivery remains unresolved and blocks further sends. End-to-end compaction behavior has not been live-tested.

`/rename <name>` is supported with a nonempty single-line name, at most 120 UTF-8 bytes, no leading/trailing whitespace or control characters. Bare `/rename` (interactive picker), additional lines, and other commands remain blocked. The name is passed as literal text, not shell syntax. Delivery can match the exact `/rename` command envelope and its exact arguments; the sidebar title changes only when discovered session metadata reports it. Receipt is not proof that the title changed. Existing no-retry and coordinated-control restrictions apply. Renaming does not change the thread routing identity. Live rename behavior has not been tested during implementation.

`/help` and `/status` remain blocked pending interactive-panel behavior validation. `/model` needs dedicated model-change handling. `/exit` and permission/configuration commands remain blocked. Personal skills are blocked by default and can be enabled explicitly in the server configuration below.

Command delivery confirmation accepts the matching local `<command-name>` / `<command-message>` / empty `<command-args>` transcript envelope. Only the information commands `/cost` and `/context` also accept matching plain text; `/compact` requires the envelope. Acknowledged `/clear` uses the context-clear-requested lifecycle described above instead of waiting for transcript evidence. This envelope structure was observed for other local commands in the current session; `/cost` and `/context` end-to-end transcript behavior has NOT been live-tested. Command observation confirms receipt only, not successful output rendering or completion. If the local command is not recorded in the supported form, delivery remains unresolved and blocks further sends; there is no automatic retry or manual bypass.

Output is displayed through the existing transcript view when recorded there. Some CLI versions may render information only in the terminal; do not imply a successful GUI result if it is absent. No live commands were executed during implementation. Test coverage is synthetic.

## Stop agent

While a selected agent is working/running and the composer has no text or image,
the Send button becomes a square **Stop agent** control. With a draft, Send/Queue
stays available and **More > Stop agent** provides interruption instead. No extra
permanent composer control is added. Keyboard Escape remains local to dialogs
and voice capture; Enter and voice submission never activate agent Stop.

An explicit Stop sends an authenticated `/api/interrupt` request containing only
the thread and a fresh request UUID. The server pauses Harken queues for that
session under the scheduler lock, rechecks the exact server/pane/terminal/session
identity and working/running status, commits durable intent, and sends one literal
`esc` through Herdr. It never closes the pane, kills a process, sends Ctrl+C, or
accepts an arbitrary key from the client. Idle/done, approval/blocked, changed,
ambiguous, and unverified targets receive no key. A five-second per-session
cooldown limits repeated clicks with different UUIDs; replaying an existing UUID
never dispatches again, including after restart or an unknown result.

The conversation reports **Interrupt requested**, **delivery unknown**, or why it
was rejected, not a claim that the task was canceled. The normal discovered state
still shows working versus idle/done. Escape can dismiss a CLI dialog rather than
interrupt a turn, and queued prompts inside the CLI itself are outside Harken's
control. Work already performed is not undone. Harken queues remain paused until
explicit Resume; drafts and screenshot previews are preserved. Local hands-free
capture/readback stops too, preventing a late voice command from submitting work.
No automatic retry occurs. Herdr still lacks an atomic expected-identity/turn
interrupt, so a small preflight-to-key race remains; avoid other controllers.

Servers without the interrupt capability retain the old Send/Queue UI. Desktop
support requires a rebuilt client with the `interrupt_agent` bridge. Tests are
synthetic; implementation does not send Escape to a live coding session.

## Personal skill whitelist

Create `config.json` inside the private directory passed to `--state-dir`:

```json
{
  "allowed_skills": ["/pr", "/my-review", "/plugin:review"]
}
```

Set the file permissions to `0600` and restart the Harken server, then refresh the browser. For example, if the state directory is `/scratch/$USER/harken-state`:

```sh
chmod 600 "/scratch/$USER/harken-state/config.json"
```

There are no per-skill command-line flags and no browser-side permission grants. Settings > Personal skills shows the policy loaded by the connected server. All clients connected to that server share this whitelist. A missing file, empty object, or empty list enables no personal skills. Removing an entry takes effect after server restart; no hot reload. Invalid JSON, duplicate/unknown keys, unsafe file ownership/permissions, symlinks, reserved built-in names, or malformed entries stop startup rather than relaxing policy.

Names must start with `/`, contain ASCII letters/digits/hyphens/underscores, and may use colon-separated plugin namespaces. Each segment starts with a letter or digit. Maximum: 64 entries, 80 characters after `/`, 16 KiB configuration. Exact, case-sensitive matching only: `/pr` does not enable `/pr-other` or `/pr:other`. Wildcards and patterns are not supported. Built-in commands such as `/model`, `/compact`, `/clear`, `/exit`, and `/permissions` cannot be added to bypass their restrictions.

An enabled skill can be sent alone or with single-line arguments, for example `/pr rereview https://example.com/project/pull/42`. No leading/trailing whitespace, repeated initial argument separator, newlines, tabs, other control characters, or Unicode line separators are allowed. The existing 32 KiB prompt limit still applies. Arguments are passed literally to the existing CLI, never through a shell. Skills cannot be queued or combined with screenshots. Idle/identity checks, durable request deduplication, and no automatic resend still apply. The native client independently reads current authenticated server policy before posting custom commands; older desktop builds still block them and require an update.

Only whitelist skills you trust. They run with the live CLI's tools and permissions and may edit files, invoke tools, or contact external services. This is not a read-only sandbox or approval of everything the skill might do. Harken cannot distinguish a custom skill from an unknown/new CLI built-in with the same name, verify installation, or certify its behavior; review the exact command in your CLI before adding it. There is no automatic skill discovery or auto-enablement. No real skill was run during implementation.

Matching exact command-name/argument transcript envelopes or exact ordinary user text can establish receipt, never successful completion. Missing or changed envelope formats remain unconfirmed and expire through the normal 30-second notification policy without replay.

Official command reference: https://code.claude.com/docs/en/interactive-mode
