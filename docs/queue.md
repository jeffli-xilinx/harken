# Per-thread prompt queue

In coordinated LIVE mode, Enter on a working/running thread queues ordinary text. Queue cards above the composer support inline Edit/Save/Cancel and Remove. Pause/Resume control automatic advancement; Send next never overrides idle, identity, receipt, or uncertainty checks. Slash commands are never queued. Existing idle direct-send commands are unchanged.

Queues share the private SQLite submission journal. Each Claude session can have at most 20 queued/claimed items, each at most 32 KiB UTF-8. Item UUIDs are assigned before enqueue; the same UUID becomes the submission request ID. Enqueue acknowledgment alone clears the draft. An uncertain enqueue preserves the draft and disables another enqueue until GET status confirms its UUID. Do not work around uncertainty by opening another tab.

With sending enabled, a Harken server-owned worker scans every resumed queue about every 2 seconds, independently of selected thread or browser connectivity. Discovery runs once per scan and uses the Harken server's current authorized session allowlist. GET status never dispatches. Resume only resumes; dispatch happens on a later worker or authenticated POST tick.

The per-queue "Continue when disconnected" checkbox defaults ON and is persisted. Closing the app, explicitly disconnecting SSH, or losing the network does not pause background queues; the Harken server must remain running. Turn it OFF to require connected client POST ticks: a heartbeat gap over 10 seconds pauses progression until explicit Resume. The worker never refreshes client heartbeats, but observes working/idle transitions for all resumed queues, even when another thread is selected. Configuration never resumes a paused queue.

All queues restart PAUSED and require explicit Resume, including existing queues migrated to the new background default. Resume existing disconnected queues once after upgrading; they are not automatically resumed. Approval/blocked/unknown states, changed or ambiguous pinned identities, and unknown delivery pause progression. No identity rebinding occurs. Select a recovered thread explicitly to inspect/resume its queue.

Advancement requires the prior submission to be observed in the transcript, the same session to have been seen working/running after dispatch, and then idle/done. A fast turn whose working phase falls between polls can conservatively stall the queue. Resume and Send next do not bypass that lifecycle gate; inspect the original terminal. A receipt alone is not turn completion.

A queue item is durably claimed before calling the existing at-most-once submission journal, outside the queue transaction. A crash around this boundary leaves an uncertain claim that is never automatically replayed, even if no submission row was written. Unknown/rejected dispatch is not requeued. There is deliberately no force-retry or manual uncertainty override.

This is coordinated control, NOT fully safe concurrent control. Herdr has no atomic expected-identity, empty-draft, or turn-completion guard. Status can lag, another controller can interleave, and disconnection can occur during an already-started POST. Avoid terminal typing and other controllers. SQLite must remain intact on durable host-local storage outside HOME; scratch cleanup or journal removal defeats persistence. Tests use synthetic sessions only and do not inject live prompts.
