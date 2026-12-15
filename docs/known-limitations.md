# Known Limitations

Harken is a prototype, not a security boundary between users or a replacement for the original terminal.

- Settings > About shows the bundled Web UI, compiled Desktop (when present), and connected server versions and protocol. PREVIEW requires exact client/server release versions and protocol 1, including patch versions. Legacy servers without health metadata are labeled unknown, not assumed compatible. Install matching previews and reload/reconnect on mismatch. The browser checks health once per connection/page load; reload after replacing a running server. A blocked client does not pause previously authorized background server queues.
- Supported discovery depends on compatible Herdr metadata and existing supported sessions. Arbitrary terminal agents and other CLIs are not interchangeable.
- The browser polls saved messages; it does not stream tokens. Recent history is bounded and may omit older messages, tool output, sidechains, or internal records. Compaction and lifecycle compatibility need more coverage.
- Sending is opt-in and coordinated, not atomic concurrent control. Identity checks cannot eliminate the race with another controller. Never drive the same pane concurrently.
- Submitted means CLI acknowledgment, not receipt or completion. Observed means matching saved transcript evidence, not completion. Unconfirmed receipts expire after 30 seconds and are not resent. Expiration releases the pending gate but does not establish delivery or cancel work. There is no manual delivery-resolution UI.
- Queue progress still requires the expected working-to-idle transition; receipt expiration alone must not advance a running turn. Resumed queues default to continuing while disconnected; restart pauses them. Never delete the state journal to bypass pending protection.
- Model choices come from supported CLI configuration. A requested change is not verified merely because a command was acknowledged; inspect the actual session. Other providers and unsupported CLI flows remain unavailable.
- Screenshots are validated host files referenced in prompt text, not native inline attachments. The agent needs access to those files. Do not include secrets or assume that filesystem privacy prevents the agent from forwarding image contents.
- Hosted transcription sends audio to the configured provider and may incur charges. Local transcription requires separately installed dependencies and cached models. Browser microphone permissions, HTTPS requirements, and speech features vary by platform. Readback can expose conversation text to people nearby.
- The default server is loopback-only. Use SSH forwarding for remote access. VPN/reverse-proxy mobile access is an advanced deployment requiring explicit origin configuration, trusted TLS, and operator access controls; do not expose the service publicly.
- Bearer URLs, browser storage, transcripts, state journals, and attachments are sensitive. Private file modes are not encryption at rest. Harken does not make a shared account or compromised browser safe.
- Desktop source and mocked transport tests do not establish a working Windows installer. Actual Windows packaging and execution, mobile device behavior, and a fresh clean-wheel installation require release validation.

Keep the original terminal available for checking identity, delivery, approvals, and completion. See [Quick Start](quick-start.md) for conservative defaults.
