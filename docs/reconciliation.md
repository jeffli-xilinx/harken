# Resolve ambiguous delivery

A successful Herdr CLI acknowledgment is not proof that a prompt was recorded
as a separate transcript turn. Local typing, paste envelopes, or interleaved
input can make automatic matching ambiguous. Harken does not resend or treat a
substring match as delivery evidence.

When a submitted/unknown message remains unresolved, wait for the pinned session
to become idle and use Resolve delivery on the message. The review dialog shows
the submitted text and the first eligible user transcript record after the
saved pre-dispatch offset. It does not search later turns to manufacture a match.

Two explicit choices require a reason:

- Confirm received: select the displayed transcript candidate and explicitly
  acknowledge that it includes the intended prompt. This records acknowledged,
  not automatically observed or completed.
- Close without resending: close the pending gate without claiming receipt.
  This records closed-unresolved. It never dispatches the old prompt.

The evidence token binds the exact request and transcript snapshot. If new
records arrive or the session state changes, refresh/reopen the review rather
than submitting a stale decision. Replaced/truncated/missing transcripts and
changed session identity fail closed; this flow does not bypass those cases.

Resolution is durably audited in the existing private journal, including the
reason, previous state, decision, selected candidate when applicable, timestamp,
and prompt hash. It does not modify the session transcript or run any commands.
Duplicate request IDs remain non-replayable after closure.

Affected queues are paused when resolving a request. Inspect the original
terminal and explicitly Resume when ready; reconciliation itself never drains
or restarts a queue. Keep the journal intact across restarts.

This is a user acknowledgment, not an automatic guarantee. Existing coordinated
control restrictions still apply, including avoiding simultaneous terminal typing
or pane changes. Tests use synthetic transcripts and do not reconcile live state.
