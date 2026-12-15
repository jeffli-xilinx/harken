# Security scope

Harken is a developer preview, not a multi-tenant service or a security boundary
against other processes running as the same operating-system user.

## Deployment

- Keep the Harken server on loopback. Use SSH forwarding or an explicitly
  configured, VPN-reachable HTTPS reverse proxy with a trusted certificate.
- Protect the printed bearer token and QR. Possession authorizes reading allowed
  sessions and, with sending enabled, submitting work under the CLI account.
- The server validates Host independently and requires exact configured browser
  POST origins. Do not add permissive CORS, arbitrary forwarded-header trust,
  unauthenticated tunnels, or disabled TLS verification.
- Each user needs their own server process, private state directory, and a unique
  listener port on a shared host. The default port is not automatically allocated.
- Preserve WebView/browser microphone prompts and OS privacy settings. Never
  automatically grant permissions or load untrusted pages into privileged IPC.

## Session actions

Session identity is checked before dispatch, but terminal input and pane changes
are not atomically locked with Herdr. Avoid concurrent controllers/terminal typing.
A screenshot or a lifecycle status is not proof of an empty input draft.

Request IDs/digests remain durable after receipt expiry. Harken does not replay
an uncertain request. Expiry releases the receipt gate after 30 seconds without
proving delivery. Background queues can submit later work after expiry if the
remaining identity/lifecycle gates pass. Disable background continuation or pause
a queue when unattended submission is not appropriate.

The normal CLI permission policy remains authoritative. Do not use Harken to
bypass an approval. Hands-free command recognition is fallible and can misread
spoken intent; keep it opt-in and initially review drafts on screen.

## Sensitive data

State directories are owner-only; journals contain prompt text. Screenshots are
validated, re-encoded and stored as private generated files, never client paths.
Images are referenced for the existing agent to read, subject to its provider and
permissions. Do not treat screenshot content as trusted instructions.

Audio remains in tab memory until transcription. Local STT processes on the host;
cloud providers receive selected audio and explicit vocabulary. There is no
automatic daily spending cap. Deleting browser audio does not recall provider
copies. Private files are not encrypted by Harken; host storage protection applies.

## Reporting

Do not post tokens, recordings, screenshots, internal hostnames, private paths,
logs with secrets, or full transcripts in public issues. Report a security concern
privately to the repository owner using an available private contact channel.
The project currently makes no independent penetration-test or formal audit claim.
