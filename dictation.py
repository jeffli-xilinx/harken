"""Bounded, memory-only transcription. Never forward session context."""
import importlib.util
import io
from pathlib import Path
import threading
import base64
import binascii
import json
import os
import secrets
import urllib.request
import urllib.parse

MAX_AUDIO = 10 * 1024 * 1024
MAX_BODY = 14 * 1024 * 1024
MIMES = {'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/wav': 'wav', 'audio/mpeg': 'mp3'}
MODELS = {'openai': ('OPENAI_API_KEY', 'OPENAI_DICTATION_MODEL', ('gpt-transcribe', 'gpt-4o-transcribe', 'gpt-4o-mini-transcribe')), 'deepgram': ('DEEPGRAM_API_KEY', 'DEEPGRAM_DICTATION_MODEL', ('nova-3',))}


_local_lock = threading.Lock()
_local_model = None
_local_model_path = None


def local_model_dir():
    # Only the trusted host environment selects files, never request fields.
    value = os.environ.get('HARKEN_WHISPER_MODEL_DIR', '')
    path = Path(value) if value else None
    if path is None or not path.is_absolute() or not path.is_dir():
        return None
    if not all((path / name).is_file() for name in ('model.bin', 'config.json', 'tokenizer.json')):
        return None
    return path


def local_available():
    return local_model_dir() is not None and importlib.util.find_spec('faster_whisper') is not None


def local_model_label():
    path = local_model_dir()
    if path is None:
        return 'Whisper / not configured'
    # Report parameter-size family from trusted model config, never the host path.
    try:
        config = json.loads((path / 'config.json').read_text())
        width = config.get('d_model')
        family = {384:'tiny', 512:'base', 768:'small', 1024:'medium', 1280:'large'}.get(width, 'local')
        if family == 'local' and path.name in ('tiny.en', 'base.en', 'small.en', 'medium.en', 'large-v3', 'large-v3-turbo'):
            family = path.name
    except (OSError, ValueError):
        family = 'local'
    return 'Whisper ' + family + ' / CPU int8'


def providers():
    cloud = [{'id': name, 'configured': bool(os.environ.get(key)) and os.environ.get(env, models[0]) in models, 'model': os.environ.get(env, models[0]) if os.environ.get(env, models[0]) in models else models[0], 'vocabulary': True, 'local': False, 'has_cost': True} for name, (key, env, models) in MODELS.items()]
    return {'providers': [{'id': 'local', 'configured': local_available(), 'model': local_model_label(), 'vocabulary': True, 'local': True, 'has_cost': False}] + cloud, 'max_audio_bytes': MAX_AUDIO, 'max_recording_seconds': 60}


def transcribe_local(audio, vocabulary, context):
    global _local_model, _local_model_path
    if not local_available():
        raise Unavailable('Local provider needs faster-whisper and a predownloaded host model directory')
    path = local_model_dir()
    try:
        # Serialize model initialization and inference; no recording files or downloads.
        with _local_lock:
            if _local_model is None or _local_model_path != path:
                from faster_whisper import WhisperModel
                model = WhisperModel(str(path), device='cpu', compute_type='int8',
                                     cpu_threads=4, num_workers=1, local_files_only=True)
                _local_model, _local_model_path = model, path
            segments, info = _local_model.transcribe(io.BytesIO(audio), language='en', vad_filter=True,
                                                    initial_prompt=vocabulary if context and vocabulary.strip() else None,
                                                    beam_size=5, temperature=0.0,
                                                    condition_on_previous_text=False)
            if info.duration > 65:
                raise ValueError('Local audio exceeds 65 seconds')
            pieces, size = [], 0
            for segment in segments:
                size += len(segment.text)
                if size > 100000:
                    raise ValueError('Transcript too large')
                pieces.append(segment.text)
            text = ''.join(pieces).strip()
    except Exception:
        raise Unavailable('Local transcription failed; check host model setup. No automatic retry.') from None
    return {'provider': 'local', 'model': local_model_label(), 'context': context, 'text': text}


class Unavailable(Exception):
    pass


def transcribe(payload):
    if not isinstance(payload, dict) or set(payload) != {'provider', 'audio_base64', 'mime', 'vocabulary', 'context'}:
        raise ValueError('Invalid dictation fields')
    provider, encoded, mime, vocabulary, context = (payload[k] for k in ('provider', 'audio_base64', 'mime', 'vocabulary', 'context'))
    if not isinstance(provider, str) or provider not in (*MODELS, 'local') or not isinstance(mime, str) or mime not in MIMES or type(context) is not bool:
        raise ValueError('Invalid provider, MIME, or context flag')
    if not isinstance(vocabulary, str) or len(vocabulary.encode()) > 1000 or len(vocabulary.split()) > 80 or any(ord(c) < 32 and c != '\n' for c in vocabulary):
        raise ValueError('Vocabulary limited to 1000 bytes / 80 words')
    if not isinstance(encoded, str) or not encoded or len(encoded) > ((MAX_AUDIO + 2) // 3) * 4:
        raise ValueError('Audio must be nonempty and at most 10 MiB')
    try:
        audio = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Invalid audio encoding') from None
    if not audio or len(audio) > MAX_AUDIO:
        raise ValueError('Audio must be nonempty and at most 10 MiB')
    if provider == 'local':
        return transcribe_local(audio, vocabulary, context)
    key_env, model_env, models = MODELS[provider]
    key = os.environ.get(key_env)
    model = os.environ.get(model_env, models[0])
    if not key or model not in models:
        raise Unavailable('Provider not configured or unsupported host model')
    if provider == 'openai':
        boundary = secrets.token_hex(24)
        fields = {'model': model, 'response_format': 'json'}
        if context and vocabulary.strip():
            fields['prompt'] = vocabulary
        pieces = []
        for name, value in fields.items():
            pieces.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
        pieces.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="recording.{MIMES[mime]}"\r\nContent-Type: {mime}\r\n\r\n'.encode(), audio, f'\r\n--{boundary}--\r\n'.encode()])
        request = urllib.request.Request('https://api.openai.com/v1/audio/transcriptions', data=b''.join(pieces), headers={'Authorization': 'Bearer ' + key, 'Content-Type': 'multipart/form-data; boundary=' + boundary})
    else:
        params = [('model', model)]
        if context:
            params += [('keyterm', term.strip()) for term in vocabulary.splitlines() if term.strip()]
        request = urllib.request.Request('https://api.deepgram.com/v1/listen?' + urllib.parse.urlencode(params), data=audio, headers={'Authorization': 'Token ' + key, 'Content-Type': mime})
    # Disable redirects: credentials/audio may go only to the fixed provider endpoint.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=90) as response:
            raw = response.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError()
        result = json.loads(raw)
        text = result['text'] if provider == 'openai' else result['results']['channels'][0]['alternatives'][0]['transcript']
        if not isinstance(text, str) or len(text) > 100000:
            raise ValueError()
    except Exception:
        raise Unavailable('Transcription failed; check host configuration or provider status. No automatic retry.') from None
    return {'provider': provider, 'model': model, 'context': context, 'text': text}
