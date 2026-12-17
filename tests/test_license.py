"""Keep the project's license identity and distribution metadata consistent."""
import json
from pathlib import Path
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[1]


class LicenseTests(unittest.TestCase):
    def test_mit_notice_and_package_metadata(self):
        license_text = (ROOT / 'LICENSE').read_text()
        self.assertTrue(license_text.startswith('MIT License\n\nCopyright (c) 2026 Jim Wu\n'))
        self.assertIn('Permission is hereby granted, free of charge', license_text)
        self.assertIn('THE SOFTWARE IS PROVIDED "AS IS"', license_text)
        self.assertTrue(license_text.isascii())
        project = tomllib.loads((ROOT / 'pyproject.toml').read_text())['project']
        self.assertEqual(project['license'], 'MIT')
        self.assertIn('LICENSE', project['license-files'])
        self.assertIn('ui/THIRD_PARTY_NOTICES', project['license-files'])
        self.assertEqual(json.loads((ROOT / 'package.json').read_text())['license'], 'MIT')
        self.assertEqual(json.loads((ROOT / 'package-lock.json').read_text())['packages']['']['license'], 'MIT')
        cargo = tomllib.loads((ROOT / 'src-tauri/Cargo.toml').read_text())
        self.assertEqual(cargo['package']['license'], 'MIT')
        bundle = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text())['bundle']
        self.assertEqual(bundle['license'], 'MIT')
        self.assertEqual((ROOT / 'src-tauri' / bundle['licenseFile']).resolve(), ROOT / 'LICENSE')

    def test_third_party_notices_are_retained(self):
        self.assertIn('Copyright (c) 2026 T3 Tools Inc.', (ROOT / 'ui/THIRD_PARTY_NOTICES').read_text())
        self.assertTrue((ROOT / 'ui/vendor/marked-LICENSE.md').is_file())
        self.assertTrue((ROOT / 'ui/vendor/dompurify-LICENSE').is_file())


if __name__ == '__main__':
    unittest.main()
