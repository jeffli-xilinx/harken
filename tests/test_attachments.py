"""Generated pixels and mocked CLI only; never submits a real prompt."""
import base64
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid
from PIL import Image, PngImagePlugin

spec = importlib.util.spec_from_file_location('harken_server_images', Path(__file__).resolve().parents[1] / 'server.py')
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class ScreenshotTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.journal = server.SubmissionJournal(self.root / 'state')
        self.agent = dict(id='a' * 64, session=str(uuid.uuid4()), server='fixture', pane='p1', terminal='t1', status='idle')
        self.agents = [self.agent]
        stream = io.BytesIO()
        metadata = PngImagePlugin.PngInfo(); metadata.add_text('secret', 'not retained')
        Image.new('RGB', (8, 8), 'red').save(stream, format='PNG', pnginfo=metadata)
        self.payload = dict(thread=self.agent['id'], upload_id=str(uuid.uuid4()), mime='image/png', data_base64=base64.b64encode(stream.getvalue()).decode())

    def tearDown(self):
        self.tmp.cleanup()

    def upload(self):
        return self.journal.attachments.upload(self.payload, self.agents)['attachment_id']

    def test_private_metadata_stripped_idempotent(self):
        uid = self.upload(); self.assertEqual(self.upload(), uid)
        files = list((self.root / 'state' / 'attachments').iterdir())
        self.assertEqual(len(files), 1)
        self.assertEqual(files[0].stat().st_mode & 0o777, 0o600)
        self.assertEqual(files[0].parent.stat().st_mode & 0o777, 0o700)
        with Image.open(files[0]) as image:
            self.assertNotIn('secret', image.info)
        with self.assertRaises(ValueError):
            self.journal.attachments.upload(dict(self.payload, mime='image/jpeg'), self.agents)

    def test_invalid_images_and_ownership(self):
        for fields in [dict(mime='image/svg+xml'), dict(mime='image/jpeg'), dict(data_base64='not base64'), dict(data_base64=base64.b64encode(b'not an image').decode()), dict(upload_id='../x')]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.journal.attachments.upload(dict(self.payload, **fields), self.agents)
        uid = self.upload()
        for thread, agents in [('b' * 64, self.agents), (self.agent['id'], [dict(self.agent, session='changed')])]:
            with self.assertRaises(ValueError):
                self.journal.attachments.prompt(thread, 'check', [uid], agents)
        with self.assertRaises(ValueError):
            self.journal.attachments.prompt(self.agent['id'], '/clear', [uid], self.agents)
        with patch.object(server.attachments, 'MAX_PIXELS', 4), self.assertRaises(ValueError):
            self.journal.attachments.upload(dict(self.payload, upload_id=str(uuid.uuid4())), self.agents)
        with patch.object(server.attachments, 'MAX_STORE', 1), self.assertRaises(ValueError):
            self.journal.attachments.upload(dict(self.payload, upload_id=str(uuid.uuid4())), self.agents)

    def test_send_wire_reference_and_once_only(self):
        uid = self.upload()
        request = dict(thread=self.agent['id'], request_id=str(uuid.uuid4()), text='Inspect generated pixels', attachment_ids=[uid])
        source = self.root / 'transcript'; source.write_text('')
        current = dict(agent='claude', pane_id='p1', terminal_id='t1', agent_session=dict(kind='id', value=self.agent['session']), agent_status='idle')
        with patch.object(server, 'transcript', return_value=source), patch.object(server, 'run', return_value={'agent': current}) as run:
            self.assertEqual(self.journal.send(request, self.agents)['state'], 'submitted')
            self.journal.send(request, self.agents)
            prompts = [c.args for c in run.call_args_list if 'prompt' in c.args]
            self.assertEqual(len(prompts), 1)
            self.assertIn(str(self.root / 'state' / 'attachments'), prompts[0][-1])
            with self.assertRaises(ValueError):
                self.journal.send(dict(request, text='Different'), self.agents)

    def test_queue_restart_edit_keeps_ids_and_dispatch_reference(self):
        uid = self.upload(); item = str(uuid.uuid4()); thread = self.agent['id']
        self.journal.queue_action(dict(action='enqueue', thread=thread, item_id=item, text='Inspect', attachment_ids=[uid]), self.agents)
        self.journal = server.SubmissionJournal(self.root / 'state')
        self.journal.queue_action(dict(action='edit', thread=thread, item_id=item, text='Inspect revised'), self.agents)
        self.assertEqual(json.loads(self.journal.queue_status(thread)['items'][0]['attachment_ids']), [uid])
        self.journal.queue_action(dict(action='resume', thread=thread), self.agents)
        with patch.object(self.journal, 'send', return_value={'state': 'submitted'}) as send:
            self.journal.queue_action(dict(action='tick', thread=thread), self.agents)
            self.assertEqual(send.call_args.args[0]['attachment_ids'], [uid])

    def test_symlink_missing_and_disabled_fail_closed(self):
        uid = self.upload()
        file = next((self.root / 'state' / 'attachments').iterdir())
        file.unlink(); file.symlink_to(self.root / 'elsewhere')
        with self.assertRaises(OSError):
            self.journal.attachments.prompt(self.agent['id'], 'Inspect', [uid], self.agents)
        with patch.object(server.attachments, 'Image', None), self.assertRaises(ValueError):
            self.upload()


if __name__ == '__main__':
    unittest.main()
