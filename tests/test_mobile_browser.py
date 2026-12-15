"""Isolated HTTP policy tests: no real Herdr, audio, or prompts."""
import argparse
import contextlib
import http.client
import importlib.util
import io
from pathlib import Path
import threading
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('mobile_server', Path(__file__).resolve().parents[1] / 'server.py')
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class OriginTests(unittest.TestCase):
    def test_normalization(self):
        self.assertEqual(server.public_origin('https://Host.Example:443'), 'https://host.example')
        self.assertEqual(server.public_origin('https://[::1]:8443'), 'https://[::1]:8443')
        self.assertEqual(server.public_origin('https://192.0.2.1'), 'https://192.0.2.1')

    def test_invalid(self):
        for value in ['http://host', 'https://host/', 'https://host/x', 'https://host?', 'https://host#',
                      'https://u@host', 'https://u:p@host', 'https://*.example', 'https://host:0',
                      'https://host:65536', 'https://host:', 'https://host:abc', 'https://host%2eexample',
                      'https://host\\x', ' https://host', 'https://host\n', 'https://-host',
                      'https://a..b', 'https://127.1', 'https://[::1', 'https://[::1]junk', 'https://[::1]junk:443',
                      'https://host.', 'https://host/#token=x']:
            with self.subTest(value=value), self.assertRaises(argparse.ArgumentTypeError):
                server.public_origin(value)

    def test_qr_ascii_and_exact_private_url(self):
        from unittest.mock import Mock
        module = Mock()
        module.QRCode.return_value.get_matrix.return_value = [[False, True], [True, False]]
        url = 'https://phone.example:8443/#token=test-only-token'
        with contextlib.redirect_stdout(io.StringIO()) as output:
            server.terminal_qr(url, module)
        module.QRCode.assert_called_once_with(border=4)
        module.QRCode.return_value.add_data.assert_called_once_with(url)
        self.assertEqual(output.getvalue(), '  ##\n##  \n')
        self.assertTrue(output.getvalue().isascii())

    def test_qr_file_private_overwrite_and_symlink_rejected(self):
        import tempfile, pathlib, stat
        import qrcode
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / 'phone.svg'
            server.save_qr_svg('http://localhost:4317/#token=first-fixture', qrcode, path)
            first = path.read_text()
            server.save_qr_svg('http://localhost:4317/#token=second-fixture', qrcode, path)
            self.assertNotEqual(first, path.read_text())
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            link = pathlib.Path(folder) / 'link.svg'; link.symlink_to(path)
            with self.assertRaises(ValueError):
                server.save_qr_svg('fixture', qrcode, link)

    def test_qr_prerequisites_before_binding(self):
        with patch.object(server, 'ThreadingHTTPServer') as listener:
            with patch.dict('sys.modules', {'qrcode': None}):
                for public in (None, 'https://phone.example'):
                    with self.assertRaisesRegex(ValueError, 'optional harken-server'):
                        server.serve(0, set(), public=public, qr=True)
            listener.assert_not_called()

    def test_real_http(self):
        original = server.ThreadingHTTPServer
        original_serve = original.serve_forever
        for public in [None, 'https://phone.example:8443']:
            ready = threading.Event()
            captured = []
            def factory(*args):
                instance = original(*args)
                captured.append(instance)
                return instance
            def serving(instance):
                ready.set()
                original_serve(instance, poll_interval=0.01)
            with patch.object(server, 'ThreadingHTTPServer', side_effect=factory), \
                 patch.object(original, 'serve_forever', serving), \
                 patch.object(server.secrets, 'token_urlsafe', return_value='test-only-token'), \
                 patch.object(server.subprocess, 'run', side_effect=AssertionError('No real subprocess')), \
                 patch.object(server.dictation, 'transcribe', side_effect=AssertionError('No audio')), \
                 contextlib.redirect_stdout(io.StringIO()) as output:
                worker = threading.Thread(target=server.serve, args=(0, set()), kwargs={'public': public})
                worker.start()
                self.assertTrue(ready.wait(5))
                port = captured[0].server_port
                def request(method, path, extra=None, auth=True):
                    headers = {'Authorization': 'Bearer test-only-token'} if auth else {}
                    headers.update(extra or {})
                    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
                    conn.request(method, path, headers=headers)
                    response = conn.getresponse()
                    result = response.status, dict(response.getheaders()), response.read()
                    conn.close()
                    return result
                try:
                    self.assertIn((public or f'http://127.0.0.1:{port}') + '/#token=test-only-token', output.getvalue())
                    for origin in [f'http://127.0.0.1:{port}', f'http://localhost:{port}'] + ([public] if public else []):
                        self.assertEqual(request('POST', '/api/send', {'Origin': origin})[0], 403)  # read-only, not Origin rejection
                        self.assertIn(b'Sending disabled', request('POST', '/api/send', {'Origin': origin})[2])
                    for origin in ['null', '', 'https://evil.example', 'http://phone.example:8443',
                                   f'http://localhost:{port+1}', 'https://phone.example:8443/']:
                        self.assertIn(b'Cross-origin', request('POST', '/api/send', {'Origin': origin})[2])
                    self.assertIn(b'Sending disabled', request('POST', '/api/send')[2])
                    self.assertIn(b'Cross-origin', request('POST', '/api/send', {'Sec-Fetch-Mode': 'cors'})[2])
                    self.assertEqual(request('POST', '/api/send', {'Origin': f'http://evil:{port}', 'Host': f'evil:{port}'})[0], 403)
                    self.assertEqual(request('GET', '/', {'Host': 'evil.example'})[0], 403)
                    self.assertEqual(request('GET', '/api/health?token=test-only-token', auth=False)[0], 401)
                    self.assertEqual(request('POST', '/api/send', auth=False)[0], 401)
                    status, headers, body = request('GET', '/api/health')
                    self.assertEqual(status, 200)
                    self.assertEqual(headers['Permissions-Policy'], 'microphone=(self), camera=(), geolocation=()')
                    self.assertNotIn('Strict-Transport-Security', headers)
                    self.assertNotIn('Access-Control-Allow-Origin', headers)
                    if public:
                        self.assertEqual(request('GET', '/api/health', {'Host': 'phone.example:8443'})[0], 200)
                    self.assertIn(b'Cross-origin', request('POST', '/api/send', {'Origin': 'https://evil.example', 'X-Forwarded-Proto': 'https'})[2])
                finally:
                    captured[0].shutdown()
                    worker.join(5)
                    self.assertFalse(worker.is_alive())


if __name__ == '__main__':
    unittest.main()
