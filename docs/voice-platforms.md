# Voice Platforms

Voice input targets the Harken composer draft, not arbitrary operating-system
text fields. Browser and Windows desktop use the same capture, local hands-free
loop, voice commands and local-voice readback implementation. Nothing is sent
or queued by ordinary dictation. Hands-free voice commands require a separate
explicit opt-in and a configured local transcription provider.

| Capability | Localhost browser | Native Windows Tauri | iPhone native |
| --- | --- | --- | --- |
| Provider discovery | Authenticated same-origin GET | Fixed allowlisted get_json IPC | No client exists |
| Composer transcription | MediaRecorder/getUserMedia, authenticated POST | Same capture APIs, fixed dictation_transcribe IPC | Not implemented |
| Hands-free | Local provider plus WebAudio required | Same feature checks; no blanket desktop gate | Not implemented |
| Read aloud / auto-read | Speech synthesis with a localService voice | Same API; requires an installed/exposed local voice | Not implemented |
| Validation | Mocked browser regression | Mocked Tauri IPC; Windows compile check only | None |
| Actual Windows microphone / playback | Not tested here | Runtime-unverified candidate, not a validated release claim | Not applicable |

Capture requires a secure context and explicit microphone permission. Missing
MediaRecorder/getUserMedia or WebAudio is reported rather than silently pretending
to listen. Missing local speech voices is reported rather than using cloud TTS.
Windows privacy settings, device availability, WebView2 version and installed
voices still need manual validation on a Windows machine.

Tauri 2.13.1 documents on_permission_request and PermissionResponse::Default
as delegating to the platform. Wry 0.58.2's WebView2 implementation leaves default
permission requests to WebView2's permission UI. Harken preserves that default:
no auto-grant handler, unrelated web-resource hook or security bypass is added.
The existing CSP and local-content IPC scope are unchanged. User denial must be
honored; an OS-level microphone denial cannot be fixed by frontend feature checks.

The native bridge only posts to the connected Harken server's /api/dictation with
its in-memory bearer token. It caps base64 audio at the encoded 10 MiB limit and
serialized JSON at 14 MiB, validates bounded fields, uses a 110-second timeout,
and never reconnects/retries a transcription. The Harken server remains authoritative
for decoded audio, provider and vocabulary validation. Provider credentials stay
on the Harken server host; they are never sent to the WebView. Delete/Stop discards
late results but cannot cancel a native request already processing remotely.
No audio, real microphone, paid provider or Windows runtime was used in tests.
