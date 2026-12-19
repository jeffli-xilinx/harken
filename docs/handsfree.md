# Hands-free browser MVP

Open Voice settings and results, select a configured local transcription provider,
then click Start hands-free. Browser microphone permission requires this click.
Cloud providers remain available for manual dictation only, because a continuous
loop could otherwise make repeated paid calls. The one exception is the `gateway`
provider, which the server marks as hands-free capable: with it, every phrase you
speak after hands-free starts is sent to the configured voice gateway until you stop, and
Harken says so when it starts. Local audio still travels to the Harken server host.
No transcript rewriting or additional model service is used.

Utterances append to the selected draft. Review the visible draft before saying
exactly `submit message` as a separate utterance. That command uses the existing
Send/Queue readiness safeguards; busy-session queueing requires the configured
queue capability. Slash commands and markup-leading drafts cannot be voice-sent.
Exactly `discard` clears the draft; exactly `stop listening` turns hands-free off.
No wake phrase is required. Case, horizontal spacing, and trailing sentence
punctuation are ignored. No fuzzy matching, embedded commands, or partial
phrases: `send it`, `submit`, `Hey Harken, submit message`, and
`Okay Buddy, submit message` do not submit. Hands-free must already be enabled.
Recognition accuracy of the new phrase has not been measured. Recognition errors remain
possible, including accidental recognition of a command; this is not guaranteed
intent detection. There is no voice approval, model change, clear, or compact.
Escape stops listening without interrupting the agent. Selection changes cancel it.
The microphone control becomes **Stop hands-free** whenever this mode is active,
including between clips, during microphone startup, and while transcribing.
Clicking it or toggling hands-free off cancels the loop, preserves the draft,
and invalidates late recording/transcription callbacks; it never restarts the
microphone or submits a late recognized command. A pending browser microphone
permission prompt may still need to be dismissed; any stream returned afterward
is stopped without recording. A native transcription already processing cannot
be recalled, but its result is ignored. The control reports cancellation until
that operation settles. In ordinary dictation mode, Stop recording transcribes
once; Cancel microphone startup / Cancel transcription discard the pending action.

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

Auto-read starts off on every page load, including token reconnects. It requires
an explicit choice in the current page; older browser-wide saved settings,
other tabs, restored checkbox values, and one-off Read aloud actions do not
enable automatic playback. It is not persisted to localStorage or sessionStorage.
Starting hands-free enables playback temporarily, restoring the previous
page-local choice when hands-free stops. Changing Auto-read explicitly while
hands-free is active updates that choice. Turning auto-read off cancels any
active automatic speech and clears pending playback.

Enabling auto-read establishes a baseline, never backfills historical messages,
and reads new/updated assistant message IDs only while the session reports
idle/done. Transcripts often have progress snippets without a final marker:
idle is not proof that a snippet is a definitive final answer. Updated IDs can
be read again when their visible prose changes.

Browser and native Tauri share capture logic with separate authenticated
transports; actual Windows microphone/playback remains runtime-unverified.
No background or iOS reliability guarantee: permissions, audio policies, tab suspension and browser
speech engines can prevent listening/readback. Use headphones to reduce echo.
Stopping cancels pending capture/transcription continuations; already submitted
prompts cannot be recalled. No real microphone, provider or paid call is used by
the synthetic browser tests.

## Gateway read-back voice

Read-back normally uses local voices only. When the server has the `gateway`
provider configured, a "Read-back voice" selector appears in Voice settings with an
"Voice gateway (cloud: reply text is sent)" choice. With it, the text of each response
that is read aloud (code blocks and tool output are still skipped, and long replies
stop after about 6000 characters; the first sentence or two is sent on its own so audio starts after about 2.5 to 4 seconds, and the rest is fetched while it plays) is sent to the voice gateway, which returns spoken
audio that plays in the page. The choice is remembered on this device; the local voice
stays the default, and if the gateway call or playback fails Harken says so and reads
that response with the local voice instead. Each call is paid gateway usage.

## Choosing the read-back voice

Voice settings has a "Voice" picker next to "Read-back voice". With the local engine it lists this
device's voices (in the macOS app, every voice the system has, including Enhanced and Premium ones, which the web view cannot see; see below); with the gateway engine it lists the voices the server host allows
(`voice` and `voices` in `state-dir/config.json`, see `docs/dictation.md`). The choice is remembered per
engine on this device. Local voices are ranked, not listed alphabetically: downloaded Premium, Enhanced and Siri
voices first, then well-known natural voices such as Samantha, and novelty and robotic voices (Albert, Bad News,
Zarvox and the like) last, so the default sounds natural. On macOS, more natural voices can be downloaded in System
Settings > Accessibility > Spoken Content > System Voice > Manage Voices; they appear in the picker after the app is
restarted. "Play sample" speaks a short test sentence in the selected voice; with the
gateway engine that is one gateway call (the sample sentence is sent to the gateway), and it is disabled
while hands-free is on because the microphone would hear it.

### Enhanced and Premium voices on macOS

The macOS app asks the system for its installed voices and speaks with the system `say` tool, so voices you download
in System Settings > Accessibility > Spoken Content > System Voice > Manage Voices (for example "Nathan (Enhanced)")
appear in the picker, ranked first. The list is refreshed when you open Voice settings, so a voice downloaded while the
app is running shows up without a restart. The reply text goes to `say` on standard input; it never leaves the Mac and
is not written to disk. If the system voice fails, Harken falls back to the web view's basic voice. Other platforms
have no native bridge: they use the web view's own list (Windows' WebView2 already lists the installed Windows
voices).
