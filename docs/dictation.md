# Composer Dictation

The browser and native Windows Tauri UI share composer dictation and readback
controls, gated by actual browser/WebView APIs and user microphone permission.
Open the browser Harken server on localhost (including an SSH localhost forward).
Remote plain HTTP cannot record a mic. Native transcription uses a fixed,
authenticated Rust IPC bridge over the existing SSH tunnel, not frontend HTTP.
Windows microphone capture and local speech voices are runtime-unverified;
see [Voice Platforms](voice-platforms.md) for the capability and test matrix.

## Free local CPU setup

Local faster-whisper is the default selection when configured. No API key or
service charge is needed. Audio is sent through the trusted localhost connection
to the Harken server host / VDI, then processed there on CPU; no cloud audio upload.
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

The composer mic (or Ctrl/Cmd+Shift+D) starts recording after explicit provider
consent. Press again to stop and transcribe once. Escape discards an active
recording or invalidates a pending microphone permission request; it never sends
or interrupts an agent. A timer and pulsing Stop control stay in the composer.
The transcript appends only when the original thread is still selected and
editable; otherwise review it under Voice settings and results. No automatic
Send or queue action occurs. Closing settings does not stop the mic.

Consent lasts in this tab until provider change or reload. Cloud consent explicitly
authorizes a billed call on Stop; no cloud recording starts before consent.
Compare hints off/on remains an explicit two-run action, never an automatic one.
This is independently implemented behavior inspired by T3's pinned
ComposerSpeechButton.tsx and useDictationShortcut.ts, not copied React code.

## Cloud host setup

Set OPENAI_API_KEY and/or DEEPGRAM_API_KEY in the Harken server host environment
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

## Use and cost

Use the composer mic. First use opens Voice settings and results for consent;
then click the mic again to record, and Stop to transcribe. Recording stops at
60 seconds; clips over 10 MiB or empty clips cannot be transcribed. Audio stays
in browser memory, not on disk. Select a configured provider. Vocabulary is
optional, entered manually as one term/phrase per line (80 words / 1000 bytes).
Deepgram encodes each line as a repeated keyterm parameter; OpenAI receives a
prompt only with hints on. No session transcript or other session metadata is
included.

For cloud providers, check the explicit billed-upload consent box before recording.
Stop makes one paid call. For a retained clip, explicitly click Transcribe (one paid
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
No adaptive learning, automatic correction rewriting, readback, or audio disk
persistence is implemented.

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
