"""Release identities must agree across the independently packaged components."""
import json
from pathlib import Path
import re
import tomllib
import unittest


class VersionTests(unittest.TestCase):
    def test_release_identities(self):
        root = Path(__file__).resolve().parents[1]
        version = tomllib.loads((root / 'pyproject.toml').read_text())['project']['version']
        self.assertEqual(json.loads((root / 'package.json').read_text())['version'], version)
        self.assertEqual(json.loads((root / 'src-tauri/tauri.conf.json').read_text())['version'], version)
        self.assertEqual(tomllib.loads((root / 'src-tauri/Cargo.toml').read_text())['package']['version'], version)
        ui = (root / 'ui/app.js').read_text()
        self.assertEqual(re.search(r"const UI_VERSION = '([^']+)'", ui)[1], version)
        server = (root / 'server.py').read_text()
        self.assertIn("'server_version': '" + version + "'", server)
        self.assertIn('harken-server ' + version, server)
        self.assertIn('PROTOCOL_VERSION = 1', ui)
        self.assertIn('const PROTOCOL_VERSION: u64 = 1', (root / 'src-tauri/src/main.rs').read_text())
        self.assertIn("'protocol_version': 1", server)
