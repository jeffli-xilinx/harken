"""No network, microphones, or billable provider calls."""
import base64
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch, Mock
from types import SimpleNamespace
import tempfile

spec = importlib.util.spec_from_file_location('dictation_test_target', Path(__file__).resolve().parents[1] / 'dictation.py')
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
GW = d.validate_gateway({'name': 'Test gateway', 'url': 'wss://gateway.example.com/v1/realtime', 'header': 'X-Gateway-Key', 'key': 'private-secret', 'model': 'gpt-realtime-mini'})


class DictationTests(unittest.TestCase):
    def payload(self, **changes):
        return dict(provider='openai', audio_base64=base64.b64encode(b'audio').decode(), mime='audio/webm', vocabulary='Harken\nExampleTerm', context=True, **changes)

    def test_local_model_is_offline_cpu_cached_and_memory_only(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ('model.bin', 'config.json', 'tokenizer.json'):
                Path(folder, name).touch()
            factory = Mock()
            factory.return_value.transcribe.side_effect = lambda *a, **k: (iter([SimpleNamespace(text=' local transcript')]), SimpleNamespace(duration=1))
            module = SimpleNamespace(WhisperModel=factory)
            with patch.dict(os.environ, {'HARKEN_WHISPER_MODEL_DIR': folder}, clear=True), patch.object(d.importlib.util, 'find_spec', return_value=object()), patch.dict('sys.modules', {'faster_whisper': module}), patch.object(d, '_local_model', None), patch.object(d.urllib.request, 'build_opener') as network:
                self.assertTrue(d.providers()['providers'][0]['configured'])
                self.assertFalse(d.providers()['providers'][0]['has_cost'])
                p = self.payload(); p['provider'] = 'local'
                self.assertEqual(d.transcribe(p)['text'], 'local transcript')
                p['context'] = False
                d.transcribe(p)
                factory.assert_called_once_with(folder, device='cpu', compute_type='int8', cpu_threads=4, num_workers=1, local_files_only=True)
                calls = factory.return_value.transcribe.call_args_list
                self.assertIsInstance(calls[0].args[0], io.BytesIO)
                self.assertEqual(calls[0].args[0].getvalue(), b'audio')
                self.assertEqual(calls[0].kwargs['initial_prompt'], 'Harken\nExampleTerm')
                self.assertTrue(calls[0].kwargs['vad_filter'])
                self.assertIsNone(calls[1].kwargs['initial_prompt'])
                network.assert_not_called()
                segments = Mock()
                factory.return_value.transcribe.side_effect = None
                factory.return_value.transcribe.return_value = (segments, SimpleNamespace(duration=3600))
                with self.assertRaises(d.Unavailable): d.transcribe(p)
                segments.assert_not_called()

    def test_local_missing_setup_and_request_paths_refused(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(d.providers()['providers'][0]['configured'])
            p = self.payload(); p['provider'] = 'local'
            with self.assertRaises(d.Unavailable): d.transcribe(p)
            p['model_dir'] = '/etc'
            with self.assertRaises(ValueError): d.transcribe(p)
        with patch.dict(os.environ, {'HARKEN_WHISPER_MODEL_DIR': '/etc'}, clear=True):
            self.assertIsNone(d.local_model_dir())
        with tempfile.TemporaryDirectory() as folder:
            for name in ('model.bin', 'config.json', 'tokenizer.json'):
                Path(folder, name).touch()
            with patch.dict(os.environ, {'HARKEN_WHISPER_MODEL_DIR': folder}, clear=True), patch.object(d.importlib.util, 'find_spec', return_value=None):
                self.assertFalse(d.local_available())

    def test_validation_never_opens_network(self):
        with patch.object(d.urllib.request, 'build_opener') as network:
            for field, value in [('provider', 'unknown'), ('context', 1), ('mime', 'text/plain'), ('audio_base64', ''), ('audio_base64', '%%%'), ('vocabulary', 'x' * 1001)]:
                p = self.payload(); p[field] = value
                with self.assertRaises(ValueError): d.transcribe(p)
            p = self.payload(); p['session'] = 'must not forward'
            with self.assertRaises(ValueError): d.transcribe(p)
            network.assert_not_called()

    def test_openai_multipart_and_hint_toggle(self):
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'private-secret'}, clear=True), patch.object(d.urllib.request, 'build_opener') as network:
            network.return_value.open.return_value.__enter__.return_value = io.BytesIO(b'{"text":"raw transcript"}')
            self.assertEqual(d.transcribe(self.payload())['text'], 'raw transcript')
            req = network.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, 'https://api.openai.com/v1/audio/transcriptions')
            self.assertIn(b'gpt-transcribe', req.data)
            self.assertIn(b'Harken\nExampleTerm', req.data)
            self.assertIn(b'name="file"', req.data)
            network.return_value.open.return_value.__enter__.return_value = io.BytesIO(b'{"text":"raw"}')
            p = self.payload(); p['context'] = False
            d.transcribe(p)
            self.assertNotIn(b'Harken', network.return_value.open.call_args.args[0].data)

    def test_deepgram_repeated_keyterms(self):
        with patch.dict(os.environ, {'DEEPGRAM_API_KEY': 'private-secret'}, clear=True), patch.object(d.urllib.request, 'build_opener') as network:
            network.return_value.open.return_value.__enter__.return_value = io.BytesIO(json.dumps({'results': {'channels': [{'alternatives': [{'transcript': 'raw'}]}]}}).encode())
            p = self.payload(); p['provider'] = 'deepgram'
            d.transcribe(p)
            req = network.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, 'https://api.deepgram.com/v1/listen?model=nova-3&keyterm=Harken&keyterm=ExampleTerm')
            self.assertEqual(req.data, b'audio')

    def test_errors_redacted_and_no_retries(self):
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'private-secret'}, clear=True), patch.object(d.urllib.request, 'build_opener') as network:
            network.return_value.open.side_effect = RuntimeError('private-secret vocabulary upstream body')
            with self.assertRaises(d.Unavailable) as error: d.transcribe(self.payload())
            self.assertNotIn('private-secret', str(error.exception))
            network.return_value.open.assert_called_once()

    def test_configuration_no_secret_and_safe_models(self):
        with patch.dict(os.environ, {'OPENAI_API_KEY': 'private-secret', 'OPENAI_DICTATION_MODEL': 'https://evil.invalid'}, clear=True):
            self.assertNotIn('private-secret', json.dumps(d.providers()))
            with self.assertRaises(d.Unavailable): d.transcribe(self.payload())


    def gateway_modules(self, events, sent, connect_calls, fail_connect=False):
        class FakeWS:
            async def __aenter__(self): return self
            async def __aexit__(self, *exc): return False
            async def send(self, text): sent.append(json.loads(text))
            async def recv(self): return json.dumps(events.pop(0))
        class connect:
            def __init__(self, url, **kwargs):
                connect_calls.append((url, kwargs))
                if fail_connect: raise RuntimeError('private-secret upstream detail')
                self.instances.append(self)
            instances = []
            def process_redirect(self, exc): return 'wss://elsewhere.example/'  # the library default follows redirects
            async def __aenter__(self): return FakeWS()
            async def __aexit__(self, *exc): return False
        return {'websockets': SimpleNamespace(), 'websockets.asyncio': SimpleNamespace(), 'websockets.asyncio.client': SimpleNamespace(connect=connect)}

    def gateway_events(self, transcript='Hello world.', kind='conversation.item.input_audio_transcription.completed'):
        return [{'type': 'session.created'}, {'type': 'session.updated'}, {'type': 'input_audio_buffer.committed'}, {'type': 'rate_limits.updated'}, {'type': kind, 'transcript': transcript}]

    def test_gateway_listed_only_when_configured_and_hides_key(self):
        with patch.object(d, '_gateway', None):
            self.assertEqual([p for p in d.providers()['providers'] if p['id'] == 'gateway'], [])
            self.assertFalse(d.gateway_available())
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()):
            entry = [p for p in d.providers()['providers'] if p['id'] == 'gateway'][0]
            self.assertTrue(entry['configured']); self.assertEqual(entry['name'], 'Test gateway')
            self.assertFalse(entry['local']); self.assertTrue(entry['has_cost']); self.assertTrue(entry['handsfree']); self.assertTrue(entry['speech'])
            self.assertTrue(all('handsfree' not in p for p in d.providers()['providers'] if p['id'] in ('local', 'openai', 'deepgram')))
            self.assertNotIn('private-secret', json.dumps(d.providers()))
            self.assertNotIn('gateway.example.com', json.dumps(d.providers()))
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=None):
            self.assertFalse([p for p in d.providers()['providers'] if p['id'] == 'gateway'][0]['configured'])
        with patch.dict(os.environ, {'GATEWAY_KEY': 'private-secret'}, clear=True), patch.object(d, '_gateway', None):
            self.assertFalse(d.gateway_available())  # nothing is read from the environment

    def test_gateway_config_validation(self):
        base = {'url': 'wss://gw.example.com/v1/realtime', 'key': 'private-secret', 'model': 'm-1'}
        ok = d.validate_gateway(base)
        self.assertEqual((ok['name'], ok['header'], ok['transcribe_model'], ok['voice'], ok['secret']), ('Voice gateway', 'Authorization', 'whisper-1', 'alloy', 'Bearer private-secret'))
        self.assertEqual(d.validate_gateway({**base, 'header': 'X-Api-Key'})['secret'], 'private-secret')
        self.assertEqual(ok['voices'], ['alloy'])
        self.assertEqual(d.validate_gateway({**base, 'voice': 'sage', 'voices': ['coral', 'sage', 'coral', 'ash']})['voices'], ['sage', 'coral', 'ash'])
        for bad_voices in ('alloy', [1], ['a b'], ['../x'], ['v%d' % i for i in range(33)]):
            with self.assertRaises(ValueError): d.validate_gateway({**base, 'voices': bad_voices})
        for bad in ({**base, 'url': 'ws://gw.example.com/x'}, {**base, 'url': 'https://gw.example.com/x'}, {**base, 'url': 'wss://u:p@gw.example.com/x'},
                    {**base, 'url': 'wss://gw.example.com/x?model=a'}, {**base, 'url': 'wss://gw.example.com/x#f'}, {**base, 'url': 'wss:///x'},
                    {**base, 'key': 'short'}, {**base, 'key': 'has space in it'}, {**base, 'key': 5}, {**base, 'model': 'bad model'}, {**base, 'model': '../x'},
                    {**base, 'header': 'Bad Header'}, {**base, 'header': 'X:Y'}, {**base, 'name': ''}, {**base, 'voice': 'a b'}, {**base, 'extra': 1},
                    {'url': base['url'], 'key': base['key']}, [], 'x', None):
            with self.assertRaises(ValueError): d.validate_gateway(bad)

    def test_gateway_session_protocol_headers_and_hint_toggle(self):
        pcm = b'\x01\x00' * 24000
        for context, expect_hint in ((True, True), (False, False)):
            sent, calls = [], []
            with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()), \
                 patch.dict('sys.modules', self.gateway_modules(self.gateway_events(' Hello world. '), sent, calls)), patch.object(d, 'decode_pcm16', return_value=pcm), patch.object(d.urllib.request, 'build_opener') as network:
                p = self.payload(); p['provider'] = 'gateway'; p['context'] = context
                result = d.transcribe(p)
            network.assert_not_called()
            self.assertEqual(result, {'provider': 'gateway', 'model': 'whisper-1', 'context': context, 'text': 'Hello world.'})
            url, kwargs = calls[0]
            self.assertEqual(url, 'wss://gateway.example.com/v1/realtime?model=gpt-realtime-mini')
            self.assertEqual(kwargs['additional_headers'], {'X-Gateway-Key': 'private-secret'})
            self.assertEqual([e['type'] for e in sent], ['session.update', 'input_audio_buffer.append', 'input_audio_buffer.commit'])  # never a model response
            transcription = sent[0]['session']['audio']['input']['transcription']
            self.assertEqual(transcription['model'], 'whisper-1')
            self.assertEqual(transcription.get('prompt') == 'Harken\nExampleTerm', expect_hint)
            self.assertIsNone(sent[0]['session']['audio']['input']['turn_detection'])
            self.assertEqual(base64.b64decode(sent[1]['audio']), pcm)

    def test_gateway_errors_redacted_empty_audio_and_failed_transcription(self):
        pcm = b'\x01\x00' * 24000
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()), patch.object(d, 'decode_pcm16', return_value=pcm):
            p = self.payload(); p['provider'] = 'gateway'
            sent, calls = [], []
            with patch.dict('sys.modules', self.gateway_modules([], sent, calls, fail_connect=True)):
                with self.assertRaises(d.Unavailable) as error: d.transcribe(p)
            self.assertNotIn('private-secret', str(error.exception)); self.assertEqual(len(calls), 1)
            sent, calls = [], []
            with patch.dict('sys.modules', self.gateway_modules(self.gateway_events('x', kind='conversation.item.input_audio_transcription.failed'), sent, calls)):
                with self.assertRaises(d.Unavailable): d.transcribe(p)
            sent, calls = [], []
            events = [{'type': 'session.created'}, {'type': 'error', 'error': {'message': 'private-secret'}}]
            with patch.dict('sys.modules', self.gateway_modules(events, sent, calls)):
                with self.assertRaises(d.Unavailable) as error: d.transcribe(p)
            self.assertNotIn('private-secret', str(error.exception))
            sent, calls = [], []
            with patch.object(d, 'decode_pcm16', return_value=b''), patch.dict('sys.modules', self.gateway_modules([], sent, calls)):
                self.assertEqual(d.transcribe(p)['text'], '')
            self.assertEqual(calls, [])

    def test_gateway_connections_never_follow_redirects(self):
        pcm = b'\x01\x00' * 24000
        events = [{'type': 'session.created'}, {'type': 'session.updated'}, {'type': 'response.created'},
                  {'type': 'response.output_audio.delta', 'delta': base64.b64encode(b'\x02\x00' * 100).decode()},
                  {'type': 'response.done', 'response': {'status': 'completed'}}]
        modules = self.gateway_modules(self.gateway_events() + events, [], [])
        connect = modules['websockets.asyncio.client'].connect
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()), \
             patch.dict('sys.modules', modules), patch.object(d, 'decode_pcm16', return_value=pcm):
            p = self.payload(); p['provider'] = 'gateway'
            d.transcribe(p)
            d.speak({'provider': 'gateway', 'text': 'Hi'})
        self.assertEqual(len(connect.instances), 2)  # transcription and read-back
        for instance in connect.instances:
            error = RuntimeError('redirect')
            self.assertIs(instance.process_redirect(error), error)  # refused, never a new URI

    @unittest.skipUnless(importlib.util.find_spec('websockets'), 'websockets is not installed')
    def test_gateway_redirect_to_another_host_is_refused_without_sending_the_key(self):
        import asyncio
        from http import HTTPStatus
        from websockets.asyncio.server import serve
        seen = {'origin': [], 'target': []}
        async def main():
            def record_target(connection, request):
                seen['target'].append(request.headers.get('X-Gateway-Key'))
            target = await serve(lambda ws: None, '127.0.0.1', 0, process_request=record_target)
            target_port = target.sockets[0].getsockname()[1]
            def redirect(connection, request):
                seen['origin'].append(request.headers.get('X-Gateway-Key'))
                response = connection.respond(HTTPStatus.FOUND, 'moved\n')
                response.headers['Location'] = 'ws://127.0.0.1:%d/realtime' % target_port
                return response
            origin = await serve(lambda ws: None, '127.0.0.1', 0, process_request=redirect)
            gateway = {**GW, 'url': 'ws://127.0.0.1:%d/realtime' % origin.sockets[0].getsockname()[1]}
            try:
                with self.assertRaises(Exception): await asyncio.wait_for(d._gateway_speech(gateway, 'Hi', 'alloy'), 10)
                with self.assertRaises(Exception): await asyncio.wait_for(d._gateway_session(gateway, b'\x01\x00' * 24000, ''), 10)
            finally:
                for srv in (origin, target):
                    srv.close(); await srv.wait_closed()
        asyncio.run(main())
        self.assertEqual(seen['origin'], ['private-secret', 'private-secret'])  # the configured gateway was reached
        self.assertEqual(seen['target'], [])  # the redirect target never was: no key, audio or text went there

    def test_gateway_unconfigured_is_refused_without_network(self):
        p = self.payload(); p['provider'] = 'gateway'
        with patch.object(d, '_gateway', None):
            with self.assertRaises(d.Unavailable): d.transcribe(p)


    def test_gateway_speech_returns_wav_and_sends_only_the_text(self):
        pcm = b'\x02\x00' * 2400
        events = [{'type': 'session.created'}, {'type': 'session.updated'}, {'type': 'response.created'},
                  {'type': 'response.output_audio.delta', 'delta': base64.b64encode(pcm[:3000]).decode()},
                  {'type': 'response.output_audio.delta', 'delta': base64.b64encode(pcm[3000:]).decode()},
                  {'type': 'response.done', 'response': {'status': 'completed'}}]
        sent, calls = [], []
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()), \
             patch.dict('sys.modules', self.gateway_modules(events, sent, calls)), patch.object(d.urllib.request, 'build_opener') as network:
            result = d.speak({'provider': 'gateway', 'text': ' Hello there. \n'})
        network.assert_not_called()
        self.assertEqual(set(result), {'provider', 'model', 'voice', 'mime', 'audio_base64'}); self.assertEqual(result['voice'], 'alloy')
        self.assertEqual(result['mime'], 'audio/wav')
        wav = base64.b64decode(result['audio_base64'])
        self.assertEqual(wav[:4], b'RIFF'); self.assertEqual(wav[8:16], b'WAVEfmt '); self.assertEqual(wav[44:], pcm)
        self.assertEqual(int.from_bytes(wav[24:28], 'little'), 24000); self.assertEqual(int.from_bytes(wav[40:44], 'little'), len(pcm))
        self.assertEqual(calls[0][1]['additional_headers'], {'X-Gateway-Key': 'private-secret'})
        self.assertEqual(sent[0]['session']['output_modalities'], ['audio'])
        self.assertEqual(sent[1]['item']['content'][0]['text'], '<text>Hello there.</text>')
        self.assertEqual([e['type'] for e in sent], ['session.update', 'conversation.item.create', 'response.create'])

    def test_gateway_speech_voice_must_be_an_allowed_choice(self):
        events = [{'type': 'session.created'}, {'type': 'session.updated'}, {'type': 'response.created'},
                  {'type': 'response.output_audio.delta', 'delta': base64.b64encode(b'\x02\x00' * 100).decode()},
                  {'type': 'response.done', 'response': {'status': 'completed'}}]
        gw = d.validate_gateway({'url': 'wss://gateway.example.com/v1/realtime', 'key': 'private-secret', 'model': 'm-1', 'voice': 'alloy', 'voices': ['coral']})
        with patch.object(d, '_gateway', gw), patch.object(d.importlib.util, 'find_spec', return_value=object()):
            self.assertEqual([p for p in d.providers()['providers'] if p['id'] == 'gateway'][0]['voices'], ['alloy', 'coral'])
            sent, calls = [], []
            with patch.dict('sys.modules', self.gateway_modules(events, sent, calls)):
                result = d.speak({'provider': 'gateway', 'text': 'Hi', 'voice': 'coral'})
                self.assertEqual(result['voice'], 'coral')
                self.assertEqual(sent[0]['session']['audio']['output']['voice'], 'coral')
                for bad in ('shimmer', '', None, 5, ['coral']):
                    with self.assertRaises(ValueError): d.speak({'provider': 'gateway', 'text': 'Hi', 'voice': bad})
                with self.assertRaises(ValueError): d.speak({'provider': 'gateway', 'text': 'Hi', 'extra': 1})
            self.assertEqual(len(calls), 1)  # rejected voices never reached the gateway

    def test_gateway_speech_validation_and_redacted_failures(self):
        good = {'provider': 'gateway', 'text': 'Hi'}
        with patch.object(d, '_gateway', GW), patch.object(d.importlib.util, 'find_spec', return_value=object()):
            sent, calls = [], []
            with patch.dict('sys.modules', self.gateway_modules([], sent, calls)):
                for bad in ({**good, 'provider': 'openai'}, {**good, 'text': ''}, {**good, 'text': '   '}, {**good, 'text': 'x' * 1501}, {**good, 'text': 'a\x00b'}, {**good, 'text': 5}, {**good, 'extra': 1}, {'text': 'Hi'}, 'Hi'):
                    with self.assertRaises(ValueError): d.speak(bad)
            self.assertEqual(calls, [])
            sent, calls = [], []
            with patch.dict('sys.modules', self.gateway_modules([], sent, calls, fail_connect=True)):
                with self.assertRaises(d.Unavailable) as error: d.speak(good)
            self.assertNotIn('private-secret', str(error.exception))
            events = [{'type': 'session.created'}, {'type': 'session.updated'}, {'type': 'response.done', 'response': {'status': 'completed'}}]
            with patch.dict('sys.modules', self.gateway_modules(events, [], [])):
                with self.assertRaises(d.Unavailable): d.speak(good)  # no audio produced
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(d.Unavailable): d.speak(good)


if __name__ == '__main__':
    unittest.main()
