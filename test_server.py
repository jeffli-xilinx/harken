import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('harken_server', Path(__file__).with_name('server.py'))
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class TranscriptTests(unittest.TestCase):
    def parse(self, rows, suffix=b'', **kwargs):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'session.jsonl'
            path.write_bytes(b''.join(json.dumps(r).encode() + b'\n' for r in rows) + suffix)
            return server.recent(path, **kwargs)

    def row(self, uid, parent, role, content):
        return {'uuid': uid, 'parentUuid': parent, 'type': role, 'message': {'content': content}}

    def test_command_envelope_is_clean_event(self):
        text = '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>'
        result = self.parse([self.row('cmd', None, 'user', text)])
        self.assertEqual(result['messages'][0]['text'], '/clear')
        self.assertEqual(result['messages'][0]['kind'], 'command')
        self.assertEqual(result['messages'][0]['role'], 'system')

    def test_command_envelope_tag_orders_and_strict_boundaries(self):
        from itertools import permutations
        fields = ['<command-message>pr</command-message>', '<command-name>/pr</command-name>',
                  '<command-args>review https://example.com/project/pull/73</command-args>']
        expected = '/pr review https://example.com/project/pull/73'
        for tags in permutations(fields):
            text = ' '.join(tags)
            result = self.parse([self.row('cmd', None, 'user', text)])
            self.assertEqual(result['messages'][0]['text'], expected)
            self.assertEqual(result['messages'][0]['kind'], 'command')
            self.assertTrue(server.command_envelope(text, expected, allowed_skills={'/pr'}))
            self.assertFalse(server.command_envelope(text, expected + ' extra', allowed_skills={'/pr'}))
        text = ' '.join(fields)
        for invalid in ('Example: ' + text, text + ' extra', text + fields[0], ' '.join(fields[:2]), text.replace('</command-args>', '</wrong>')):
            self.assertIsNone(server.parse_command_envelope(invalid))
            self.assertFalse(server.command_envelope(invalid, expected, allowed_skills={'/pr'}))

    def test_tool_activity_is_description_not_raw_command(self):
        row = self.row('a', None, 'assistant', [{'type':'tool_use', 'name':'Bash', 'input':{'description':'Run tests', 'command':'private command'}}])
        activity = self.parse([row])['activity']
        self.assertEqual(activity['text'], 'Tool: Bash - Run tests')
        self.assertNotIn('private command', activity['text'])

    def test_model_from_latest_active_assistant(self):
        a = self.row('a', None, 'assistant', 'first'); a['message']['model'] = 'model-one'
        b = self.row('b', 'a', 'assistant', 'other branch'); b['message']['model'] = 'wrong-model'
        c = self.row('c', 'a', 'assistant', 'current'); c['message']['model'] = 'model-two'
        d = self.row('d', 'c', 'user', 'next')
        self.assertEqual(self.parse([a, b, c, d])['model'], 'model-two')
        self.assertIsNone(self.parse([self.row('u', None, 'user', 'hello')])['model'])

    def test_active_chain_excludes_other_branch(self):
        rows = [self.row('a', None, 'user', 'hello'), self.row('b', 'a', 'assistant', 'old branch'), self.row('c', 'a', 'assistant', 'current')]
        self.assertEqual([m['text'] for m in self.parse(rows)['messages']], ['hello', 'current'])

    def test_tool_results_and_partial_lines_not_rendered(self):
        rows = [self.row('a', None, 'user', 'hello'), self.row('b', 'a', 'user', [{'type': 'tool_result', 'content': 'private tool output'}]), self.row('c', 'b', 'assistant', [{'type': 'text', 'text': '<script>literal text</script>'}])]
        result = self.parse(rows, b'{"uuid":')
        self.assertEqual(len(result['messages']), 2)
        self.assertEqual(result['messages'][1]['text'], '<script>literal text</script>')

    def test_limit(self):
        rows = [self.row(str(i), str(i - 1) if i else None, 'user', str(i)) for i in range(10)]
        result = self.parse(rows, limit=3)
        self.assertEqual([m['text'] for m in result['messages']], ['7', '8', '9'])
        self.assertTrue(result['bounded'])

    def test_sidechain_not_selected(self):
        a = self.row('a', None, 'user', 'main')
        b = self.row('b', None, 'user', 'side'); b['isSidechain'] = True
        self.assertEqual([m['text'] for m in self.parse([a, b])['messages']], ['main'])


class DiscoveryTests(unittest.TestCase):
    def test_stale_server_does_not_hide_running_server(self):
        listing = SimpleNamespace(returncode=0, stdout='name status\nstale running\nlive running\n')
        agent = {'agent': 'claude', 'agent_session': {'kind': 'id', 'value': '12345678-1234-1234-1234-123456789abc'},
                 'pane_id': 'p1', 'terminal_id': 'term1', 'cwd': '/project'}
        with patch.object(server.subprocess, 'run', return_value=listing), patch.object(server, 'run', side_effect=[RuntimeError('stale'), {'agents': [agent]}]):
            found = server.discover()
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]['server'], 'live')
        self.assertEqual(found[0]['project'], '/project')


class IntegrationCheckTests(unittest.TestCase):
    def status(self, stdout, returncode=0):
        result = SimpleNamespace(returncode=returncode, stdout=stdout)
        with patch.object(server.subprocess, 'run', return_value=result):
            return server.claude_integration_installed()

    def test_not_installed(self):
        self.assertFalse(self.status('pi: not installed (/x)\nclaude: not installed (/y)\n'))

    def test_installed(self):
        self.assertTrue(self.status('claude: current (v10) (/y)\n'))

    def test_unknown_when_missing_or_failing(self):
        self.assertIsNone(self.status('pi: not installed (/x)\n'))
        self.assertIsNone(self.status('', returncode=1))
        with patch.object(server.subprocess, 'run', side_effect=OSError):
            self.assertIsNone(server.claude_integration_installed())


if __name__ == '__main__':
    unittest.main()
