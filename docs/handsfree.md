# Hands-free browser MVP

Open Voice settings and results, select a configured local transcription provider,
then click Start hands-free. Browser microphone permission requires this click.
Cloud providers remain available for manual dictation only: a continuous loop could
otherwise make repeated paid calls. Local audio still travels to the Harken server host.
No transcript rewriting or additional model service is used.

Utterances append to the selected draft. Review the visible draft before saying
exactly `send it`. That command uses the existing Send/Queue readiness safeguards;
busy-session queueing requires the configured queue capability. Slash commands and
markup-leading drafts cannot be voice-sent. Exactly `discard` clears the draft;
exactly `stop listening` turns capture off. Case and trailing sentence punctuation
are ignored, not embedded commands in longer phrases. Recognition errors remain
possible, including accidental recognition of a command; this is not guaranteed
intent detection. There is no voice approval, model change, clear, or compact.
Escape stops listening without interrupting the agent. Selection changes cancel it.

Level-based VAD calibrates briefly, requires at least 300ms of detected voice and
about 1500ms of silence, with a 60-second capture limit. Silence-only clips are
not transcribed. Noise, soft speech, and microphone processing can confuse this
simple detector. Missing WebAudio fails closed for hands-free, not manual dictation.
States indicate listening, transcribing, draft ready, speaking, or stopped.

Assistant messages have Read aloud buttons. Code (including inline code) is omitted;
tool logs and hidden thinking are not included. Stop readback cancels speech.
Only browser voices explicitly marked localService are used, with no cloud fallback.
If none are available, readback reports unavailable. Speech pauses/discards active
capture, then reacquires only for the same active listening epoch and thread.

Auto-read is off by default. Enabling it establishes a baseline, never backfills
historical messages, and reads new/updated assistant message IDs only while the
session reports idle/done. Transcripts often have progress snippets without a
final marker: idle is not proof that a snippet is a definitive final answer.
Updated IDs can be read again when their visible prose changes.

Browser-first only; native Tauri capture is unsupported. No background or iOS
reliability guarantee: permissions, audio policies, tab suspension and browser
speech engines can prevent listening/readback. Use headphones to reduce echo.
Stopping cancels pending capture/transcription continuations; already submitted
prompts cannot be recalled. No real microphone, provider or paid call is used by
the synthetic browser tests.
