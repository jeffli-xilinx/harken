"""Read-only Harken prototype. No agent input or transcript writes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent


def run(*args):
    result = subprocess.run(['herdr', *args], capture_output=True, text=True, timeout=8)
    if result.returncode:
        raise RuntimeError('Herdr query failed')
    return json.loads(result.stdout)['result']


def discover():
    result = subprocess.run(['herdr', 'session', 'list'], capture_output=True, text=True, timeout=8)
    if result.returncode:
        raise RuntimeError('Herdr discovery failed')
    agents = []
    for line in result.stdout.splitlines()[1:]:
        fields = line.split()
        if len(fields) < 2 or fields[1] != 'running':
            continue
        server = fields[0]
        try:
            listed = run('--session', server, 'agent', 'list')['agents']
        except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
            continue  # One stale server must not hide other running servers.
        for agent in listed:
            identity = agent.get('agent_session') or {}
            sid = identity.get('value', '')
            if agent.get('agent') != 'claude' or identity.get('kind') != 'id' or not re.fullmatch(r'[a-f0-9-]{36}', sid):
                continue
            key = '\0'.join([server, agent['pane_id'], agent['terminal_id'], sid])
            agents.append({'id': hashlib.sha256(key.encode()).hexdigest(),
                           'server': server, 'pane': agent['pane_id'], 'session': sid,
                           'project': agent.get('cwd') or '(unknown)',
                           'title': agent.get('terminal_title_stripped') or 'Untitled session',
                           'status': agent.get('agent_status', 'unknown')})
    return agents


def recent(path, limit=40, max_bytes=2 * 1024 * 1024):
    """Bounded tail; follow the final observed parent chain, never render raw HTML."""
    with path.open('rb') as stream:
        size = stream.seek(0, 2)
        start = max(0, size - max_bytes)
        stream.seek(start)
        if start:
            stream.readline()
        data = stream.read(max_bytes)
    rows = []
    for line in data.splitlines(keepends=True):
        if not line.endswith(b'\n'):
            continue
        try:
            row = json.loads(line)
        except (ValueError, UnicodeDecodeError):
            continue
        if isinstance(row, dict) and row.get('uuid') and not row.get('isSidechain'):
            rows.append(row)
    by_id = {r['uuid']: r for r in rows}
    chain, seen = [], set()
    current = rows[-1] if rows else None
    while current and current['uuid'] not in seen:
        seen.add(current['uuid'])
        chain.append(current)
        current = by_id.get(current.get('parentUuid'))
    messages = []
    for row in reversed(chain):
        if row.get('type') not in ('user', 'assistant') or row.get('isMeta'):
            continue
        content = (row.get('message') or {}).get('content', [])
        if isinstance(content, str):
            text = content
        elif isinstance(content, list):
            text = '\n'.join(b.get('text', '') for b in content if isinstance(b, dict) and b.get('type') == 'text')
        else:
            continue
        if text.strip() and not text.lstrip().startswith(('<task-notification>', '<system-reminder>')):
            messages.append({'id': row['uuid'], 'role': row['type'], 'text': text[:64000]})
    return {'messages': messages[-limit:], 'bounded': bool(start or len(messages) > limit),
            'notice': 'Recent saved messages; token streaming is not yet supported.'}


def serve(port, allowed, discover_all=False):
    token = secrets.token_urlsafe(32)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # Never log URLs, tokens, or conversation data.

        def reply(self, status, data, kind='application/json'):
            body = json.dumps(data).encode() if kind == 'application/json' else data
            self.send_response(status)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            parsed = urlsplit(self.path)
            if parsed.path.startswith('/api/'):
                if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token):
                    return self.reply(401, {'error': 'Authentication required'})
                if parsed.path == '/api/health':
                    return self.reply(200, {'status': 'ok', 'mode': 'read-only'})
                try:
                    agents = [a for a in discover() if discover_all or a['session'] in allowed]
                    if parsed.path == '/api/threads':
                        return self.reply(200, {'threads': [{k: v for k, v in a.items() if k != 'session'} for a in agents]})
                    if parsed.path == '/api/messages':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        agent = next((a for a in agents if a['id'] == key), None)
                        if not agent:
                            return self.reply(404, {'error': 'Session ended, changed, or not allowed'})
                        paths = list((Path.home() / '.claude/projects').glob('*/' + agent['session'] + '.jsonl'))
                        if len(paths) != 1:
                            return self.reply(409, {'error': 'Transcript unavailable or ambiguous'})
                        return self.reply(200, recent(paths[0]))
                    return self.reply(404, {'error': 'Unknown endpoint'})
                except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                    return self.reply(503, {'error': 'Session data temporarily unavailable'})
            files = {'/': ('index.html', 'text/html; charset=utf-8'),
                     '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
                     '/vendor/marked.js': ('vendor/marked.js', 'text/javascript; charset=utf-8'),
                     '/vendor/purify.js': ('vendor/purify.js', 'text/javascript; charset=utf-8'),
                     '/style.css': ('style.css', 'text/css; charset=utf-8')}
            if parsed.path not in files:
                return self.reply(404, {'error': 'Not found'})
            name, kind = files[parsed.path]
            return self.reply(200, (ROOT / 'ui' / name).read_bytes(), kind)

    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    print(f'Harken read-only: http://127.0.0.1:{server.server_port}/#token={token}', flush=True)
    print(('Discovery enabled for this user: select a thread to read its transcript.' if discover_all else 'Only explicitly allowed sessions are exposed.') + ' Sending is disabled.', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4317)
    access = parser.add_mutually_exclusive_group(required=True)
    access.add_argument('--allow-session', action='append', default=[], help='Exact Claude session UUID; repeat to allow more')
    access.add_argument('--discover', action='store_true', help='Authorize discovery and selected-thread reading for this user\'s live Herdr Claude sessions')
    args = parser.parse_args()
    if any(not re.fullmatch(r'[a-f0-9-]{36}', s) for s in args.allow_session):
        parser.error('Invalid session UUID')
    serve(args.port, set(args.allow_session), args.discover)
