# Composer Dictation

The browser and native Windows Tauri UI share composer dictation and readback
controls, gated by actual browser/WebView APIs and user microphone permission.
Open the browser Harken server on localhost (including an SSH localhost forward)
or a configured trusted HTTPS origin. Remote plain HTTP cannot record a mic. Native transcription uses a fixed,
authenticated Rust IPC bridge over the existing SSH tunnel, not frontend HTTP.
Windows microphone capture and local speech voices are runtime-unverified;
see [Voice Platforms](voice-platforms.md) for the capability and test matrix.

![Synthetic local-provider Voice settings in the browser](images/voice-settings.png)

Synthetic browser fixture, not evidence of microphone access on a physical device.
See the [UI tour](ui-tour.md#voice-controls) for the capture/review workflow.

## Free local CPU setup

Local faster-whisper is the default selection when configured. No API key or
service charge is needed. Audio is sent through the authenticated SSH/localhost or trusted HTTPS connection
to the Harken server host, then processed there on CPU; no cloud audio upload.
Install and download explicitly BEFORE starting the Harken server, not during a request:

```sh
conda activate harken-dev
python -m pip install faster-whisper==1.2.1 av==16.1.0 ctranslate2==4.9.3
# Choose a host-local model destination and keep all download caches in scratch.
export HF_HOME="/scratch/$USER/tmp/harken-hf-cache"
export HARKEN_WHISPER_MODEL_DIR="/scratch/$USER/tmp/harken-models/base.en"
python -c 'import os; from huggingface_hub import snapshot_download; snapshot_download("Systran/faster-whisper-base.en", local_dir=os.environ["HARKEN_WHISPER_MODEL_DIR"], allow_patterns=["model.bin", "config.json", "tokenizer.json", "vocabulary.txt"])'
# Start the Harken server in this environment using normal discovery/access options.
```

Only the trusted host environment can select the absolute model directory; clients
cannot supply model paths. Discovery requires the optional faster-whisper dependency
and model.bin, config.json, tokenizer.json in that directory. Startup/inference never
downloads a model: loading uses local_files_only=True, CPU int8, four CPU threads and
one worker. The model is lazily loaded once and requests are serialized. Recordings
are decoded from memory with PyAV, not written to disk. These versions are pinned
because PyAV 19 removed an API used by faster-whisper 1.2.1. Local clips exceeding
65 seconds of decoded duration are refused before segment iteration; decoding and
VAD occur before that check, so the compressed byte bound is not a strict decoded
memory bound. Use only trusted clients. VAD filters silence to reduce
hallucinations but may omit very soft speech. Vocabulary hints use initial_prompt
only when enabled. English is fixed for this initial provider. base.en was a quick
first sample and produced meaning-changing errors in the user's trial. Prefer an
explicit medium.en trial now; accuracy on the same user recording remains unverified.
Decoding uses beam size 5, temperature 0, and no previous-text conditioning for
short standalone dictation. This is not a guarantee against hallucination or accent errors;
 explicitly download
Systran/faster-whisper-small.en into a different directory and change the environment
for an accuracy comparison (more CPU time / memory). Restart after changing setup.

Choose a configured provider in Settings > Voice. The composer mic (or
Ctrl/Cmd+Shift+D) starts recording after browser/OS microphone permission. In
ordinary dictation, press Stop to transcribe once. During microphone startup or
transcription, the same control cancels the pending action. Escape discards an
active recording or invalidates pending capture/transcription; it never sends
or interrupts an agent. A timer and pulsing Stop control stay in the composer.
The transcript appends only when the original thread is still selected and
editable; otherwise review it under Voice settings and results. No automatic
Send or queue action occurs. Closing settings does not stop the mic.

There is no separate in-app consent checkbox. Selecting a cloud provider and
stopping a recording makes a billed upload; browser/OS microphone permissions
still apply. Compare hints off/on remains an explicit two-run action, never an
automatic one.
This is independently implemented behavior inspired by T3's pinned
ComposerSpeechButton.tsx and useDictationShortcut.ts, not copied React code.

## On-device dictation (macOS app)

The macOS desktop app records from the Mac microphone itself instead of using the
web view's microphone. The web view's `MediaRecorder` can start several seconds
late and lose the beginning of what you say; the native recorder keeps the input
open (paused, so macOS shows no recording indicator) and starts in a fraction of a
second. This applies to **every** provider, so recordings sent to a server
provider also get a clean start. Audio stays in memory in the app; the native
recorder never writes it to disk.

What happens to the audio then depends on the provider you pick:

- `mac (on-device)`: a local Whisper model (whisper.cpp) transcribes it on this
  Mac. No audio goes to the Harken server or the cloud.
- a server provider such as `local`: the app sends the recording to the Harken
  server as 16 kHz mono WAV, exactly as it would send a web view recording.

Either way the text is added to the selected thread's draft, so you must be
connected to a Harken server with a thread selected before you can record.
Hands-free mode and its voice commands (`submit message`, `discard`,
`stop listening`) also use the native recorder in the app: it reports the live
input level so a pause of about 1.2 seconds ends each phrase, and with
`mac (on-device)` every phrase is transcribed on this Mac. Each phrase is
transcribed after you stop speaking, so on an older Intel Mac expect a second or
two before a command takes effect. Whisper's non-speech labels such as
`[BLANK_AUDIO]` are dropped.

**Which microphone.** The app follows the system's default input, so choosing
AirPods (or any other device) in System Settings or the menu bar works. Voice
settings also has a Microphone picker to pin a specific input for Harken; the
choice is remembered on this Mac. A Bluetooth headset microphone needs a few
seconds to come up the first time macOS opens it (the headset switches to its
call profile), so the first recording after a quiet period starts slowly: the
button shows "Starting microphone" and nothing is recorded until audio is really
flowing. Hands-free keeps the input open between phrases, so only the first start
waits; Harken stores no audio while it waits for you to speak, and releases the
microphone when hands-free stops. A built-in or USB microphone starts in about a
quarter of a second.

Download a model yourself (startup never downloads one) and place it in the
app's models directory to enable `mac (on-device)`:

```sh
mkdir -p "$HOME/Library/Application Support/com.harken.desktop/models"
curl -fL -o "$HOME/Library/Application Support/com.harken.desktop/models/ggml-small.en.bin" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin
```

The largest `ggml-*.bin` file in that directory is used; `HARKEN_MAC_WHISPER_MODEL`
can point to a specific file. Restart the app after adding a model. It is
selected by default when a model is present. A recording made by the native
recorder can be transcribed by either kind of provider. A clip recorded in a
browser cannot be handed to `mac (on-device)`, so switching to it discards such a
clip; record again. Transcription is CPU-only: larger models
are more accurate but slower, so on older Intel Macs prefer `small.en` or
`base.en`. Building it needs `cmake` and Xcode command line tools; set
`MACOSX_DEPLOYMENT_TARGET=10.15` and `CMAKE_OSX_DEPLOYMENT_TARGET=10.15` with
older command line tools.

## Cloud host setup

Set OPENAI_API_KEY and/or DEEPGRAM_API_KEY (or see the voice gateway section below) in the Harken server host environment
before starting server.py. Never put provider keys in browser settings, URLs,
source files, or shell commands containing literal keys. For example, in Bash:

```sh
read -rsp 'OpenAI key: ' OPENAI_API_KEY; export OPENAI_API_KEY; printf '\n'
read -rsp 'Deepgram key: ' DEEPGRAM_API_KEY; export DEEPGRAM_API_KEY; printf '\n'
# Start the Harken server using your normal discovery/access options.
```

Optional host-only OPENAI_DICTATION_MODEL: gpt-transcribe (default),
gpt-4o-transcribe, or gpt-4o-mini-transcribe. DEEPGRAM_DICTATION_MODEL supports
nova-3 only. Unsupported models disable the provider; endpoints cannot be
configured. Restart after changing the environment. Old OpenAI model choices
may be retired by the provider; prefer the current documented default.

## Voice gateway host setup (optional)

The `gateway` provider sends the recording to a realtime speech gateway that you
configure: any WebSocket endpoint that speaks the OpenAI-style realtime protocol.
Nothing is built in. The provider appears only when the server's
`state-dir/config.json` has a `voice_gateway` object; start the server with
`--state-dir`. The server converts the clip to 24 kHz mono PCM, opens one realtime
WebSocket session, sends the audio and asks the session's built-in input
transcription (`transcribe_model`) for the text. It never asks a chat model to
answer, so it cannot act on what it hears, and results are consistent: having the
realtime model write the transcript sometimes returned nothing or changed a word,
which breaks exact voice commands. Vocabulary hints, when enabled, go in as the
transcription prompt. The realtime `model` is used only for read-back speech (see
`docs/handsfree.md`). This is a cloud provider: the audio leaves the server host
for the gateway, and the gateway's pricing and policies apply.

`config.json` must be an owner-only (mode 0600) file, which is also where the key
lives, so it is never in the repo, browser settings or a command line:

```json
{
  "voice_gateway": {
    "name": "Company gateway",
    "url": "wss://gateway.example.com/v1/realtime",
    "header": "X-Api-Key",
    "key": "<your key>",
    "model": "gpt-realtime-mini",
    "transcribe_model": "whisper-1",
    "voice": "alloy",
    "voices": ["alloy", "coral", "sage"]
  }
}
```

`url`, `key` and `model` are required. `url` must be `wss://` with no credentials or
query. `header` names the HTTP header that carries the key (default
`Authorization`, sent as `Bearer <key>`). `name` is the label shown in the app,
`transcribe_model` defaults to `whisper-1` and `voice` (the default read-back voice) to `alloy`. `voices` is an optional list (at most 32 names) of other voices the app may choose from in its voice picker; the app can request only `voice` or a name in this list, and the valid names are whatever your gateway supports. An invalid
`voice_gateway` stops the server at startup. The file may also hold `allowed_skills`.

Install the extra packages in the server's environment and restart:

```sh
pip install 'harken-server[voice-gateway]'   # websockets and av (av is also in local-stt)
```

The key is sent only in that header to the configured endpoint, redirects are not
followed, errors never include the key or gateway text, and there is no automatic
retry. Expect roughly 2 seconds per recording.

## Use and cost

Use the composer mic. If no configured provider is selected, open Voice settings
and choose one, then click the mic to record and Stop to transcribe. Recording stops at
60 seconds; clips over 10 MiB or empty clips cannot be transcribed. Audio stays
in browser memory, not on disk. Select a configured provider. Vocabulary is
optional, entered manually as one term/phrase per line (80 words / 1000 bytes).
Deepgram encodes each line as a repeated keyterm parameter; OpenAI receives a
prompt only with hints on. No session transcript or other session metadata is
included.

For cloud providers, selecting that provider means the next Stop makes one paid
transcription call. There is no extra consent checkbox. For a retained clip, explicitly click Transcribe (one paid
call), or Compare hints off/on (two paid calls). Compare uses the same clip and
provider sequentially. Each click is a fresh billed request; there is no
automatic retry or unlimited background sampling. A failed comparison can leave
one successful result and still incur charges for attempted calls. Provider
pricing/account limits apply; the application does not estimate dollar cost.
A single server request performs at most one provider call. The browser 60-second
recording bound is not a server-verified audio-duration guarantee; the server
independently enforces the byte bound.

Raw results stay visible, including prior providers' results. Append inserts a
chosen result into the CURRENT editable thread draft and fires an input event;
it never sends a prompt. Check the current thread before insertion. Delete
clears the in-memory clip/results. Reloading or closing the tab discards them.
Provider retention policies still apply after upload; deleting locally cannot
recall provider copies. Do not record sensitive content without permission.
No adaptive learning, automatic correction rewriting, or audio disk persistence
is implemented. Per-response readback and page-local opt-in auto-read use local
browser voices; see [Hands-free and Readback](handsfree.md).

## API and privacy

Authenticated GET /api/dictation/providers exposes configured status, model
labels, vocabulary capability, and bounds, never keys. Authenticated,
same-origin POST /api/dictation accepts exactly provider, audio_base64, mime,
vocabulary, and context (boolean). The body limit is 14 MiB, decoded audio limit
10 MiB. MIME allowlist: audio/webm, audio/ogg, audio/mp4, audio/wav, audio/mpeg.
No GET triggers a transcription. Logs contain no audio, vocabulary, token or
provider response body. Upstream errors are redacted; errors do not auto-retry.

Official live schemas checked December 14, 2026:

- https://developers.openai.com/api/docs/guides/speech-to-text
- https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create
- https://developers.deepgram.com/docs/keyterm

OpenAI uses multipart POST /v1/audio/transcriptions with file, model,
response_format=json and optional prompt; Deepgram uses binary POST /v1/listen
with model=nova-3 and optional repeated keyterm. No real provider requests are
needed for tests; network and microphones must be mocked.
