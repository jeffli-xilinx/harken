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


if __name__ == '__main__':
    unittest.main()
