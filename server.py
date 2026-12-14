"""Harken companion: read-only by default, optional coordinated live submission."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sqlite3
import stat
import threading
import uuid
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
                           'server': server, 'pane': agent['pane_id'], 'terminal': agent['terminal_id'], 'session': sid,
                           'project': agent.get('cwd') or '(unknown)',
                           'title': agent.get('terminal_title_stripped') or 'Untitled session',
                           'status': agent.get('agent_status', 'unknown'),
                           'cli': 'claude', 'model': None,
                           'capabilities': {'change_cli': False, 'change_model': False},
                           'model_notice': 'Live model is not exposed by the current Herdr adapter.'})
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


def transcript(agent):
    paths = list((Path.home() / '.claude/projects').glob('*/' + agent['session'] + '.jsonl'))
    if len(paths) != 1:
        raise ValueError('Transcript unavailable or ambiguous')
    return paths[0]


class SubmissionJournal:
    """At-most-once dispatch; observed is transcript evidence, not completion."""
    def __init__(self, directory):
        root = Path(directory)
        if not root.is_absolute() or root.is_symlink() or root.resolve().is_relative_to(Path.home().resolve()):
            raise ValueError('State directory must be absolute, outside HOME, and not a symlink')
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = root.stat()
        if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o700:
            raise ValueError('State directory must be owned by this user with mode 0700')
        self.path = root / 'submissions.sqlite3'
        fd = os.open(self.path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        info = os.fstat(fd)
        os.close(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise ValueError('Journal must be a private owner-only regular file')
        self.lock = threading.RLock()
        with self.connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS requests (request_id TEXT PRIMARY KEY, thread TEXT, digest TEXT, state TEXT, detail TEXT, payload TEXT, source TEXT, dev INTEGER, inode INTEGER, offset INTEGER, observed_uuid TEXT)')
            columns = {r[1] for r in db.execute('PRAGMA table_info(requests)')}
            if 'session_key' not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN session_key TEXT NOT NULL DEFAULT ''")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pending_session ON requests(thread) WHERE state IN ('submitted','unknown')")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pending_claude ON requests(session_key) WHERE state IN ('submitted','unknown') AND session_key != ''")

    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA synchronous=FULL')
        # Directory is private; SQLite rollback journals inherit database mode.
        return db

    @staticmethod
    def public(row):
        return {k: row[k] for k in ('request_id', 'thread', 'state', 'detail', 'observed_uuid')} if row else None

    def reconcile(self, db, row):
        if not row or row['state'] not in ('submitted', 'unknown'):
            return row
        try:
            with open(row['source'], 'rb') as stream:
                info = os.fstat(stream.fileno())
                if (info.st_dev, info.st_ino) != (row['dev'], row['inode']) or info.st_size < row['offset']:
                    return row
                stream.seek(row['offset'])
                # Bounded scan fails closed if evidence is outside this window.
                for line in stream.read(4 * 1024 * 1024).splitlines(keepends=True):
                    if not line.endswith(b'\n'):
                        continue
                    try:
                        item = json.loads(line)
                    except (ValueError, UnicodeDecodeError):
                        continue
                    if not isinstance(item, dict) or item.get('type') != 'user' or item.get('isMeta') or item.get('isSidechain'):
                        continue
                    content = (item.get('message') or {}).get('content')
                    if isinstance(content, list) and content and all(isinstance(b, dict) and b.get('type') == 'text' for b in content):
                        content = '\n'.join(b.get('text', '') for b in content)
                    if not isinstance(content, str):
                        continue
                    # Claude trims outer whitespace on TUI submission. Match only that
                    # normalization on the FIRST ordinary user turn; never skip interleaving.
                    if content.strip() == json.loads(row['payload'])['text'].strip() and item.get('uuid'):
                        db.execute("UPDATE requests SET state='observed', detail='Exact user text observed; not proof of completion', observed_uuid=? WHERE request_id=?", (item['uuid'], row['request_id']))
                        return db.execute('SELECT * FROM requests WHERE request_id=?', (row['request_id'],)).fetchone()
                    return row
        except OSError:
            pass
        return row

    def status(self, thread, session_key=''):
        with self.lock, self.connect() as db:
            row = db.execute("SELECT * FROM requests WHERE thread=? OR ((session_key=? OR session_key='') AND state IN ('submitted','unknown')) ORDER BY (state IN ('submitted','unknown')) DESC, rowid DESC LIMIT 1", (thread, session_key)).fetchone()
            return self.public(self.reconcile(db, row))

    def send(self, payload, agents):
        if not isinstance(payload, dict) or set(payload) != {'request_id', 'thread', 'text'}:
            raise ValueError('Expected request_id, thread, text')
        rid, thread, text = (payload[k] for k in ('request_id', 'thread', 'text'))
        if not isinstance(rid, str) or not re.fullmatch(r'[a-f0-9-]{36}', rid):
            raise ValueError('Invalid request ID')
        uuid.UUID(rid)
        if not isinstance(thread, str) or not re.fullmatch(r'[a-f0-9]{64}', thread):
            raise ValueError('Invalid thread')
        if not isinstance(text, str) or not text.strip() or len(text.encode('utf-8')) > 32768 or text.lstrip().startswith(('/', '<')) or any(ord(c) < 32 and c not in '\n\t' or 127 <= ord(c) < 160 for c in text):
            raise ValueError('Use plain text, at most 32 KiB; commands/control input are forbidden')
        encoded = json.dumps(payload, sort_keys=True)
        digest = hashlib.sha256(encoded.encode()).hexdigest()
        with self.lock, self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            existing = db.execute('SELECT * FROM requests WHERE request_id=?', (rid,)).fetchone()
            if existing:
                if existing['digest'] != digest:
                    raise ValueError('Request ID payload conflict')
                return self.public(self.reconcile(db, existing))
            agent = next((a for a in agents if a['id'] == thread), None)
            session_key = agent['session'] if agent else ''
            pending = db.execute("SELECT * FROM requests WHERE (thread=? OR session_key=? OR session_key='') AND state IN ('submitted','unknown')", (thread, session_key)).fetchone()
            pending = self.reconcile(db, pending)
            detail = 'Session changed, ended, or not allowed'
            source, info = None, None
            if pending and pending['state'] in ('submitted', 'unknown'):
                detail = 'Unresolved request blocks this session'
            elif agent and sum(a['session'] == session_key for a in agents) != 1:
                detail = 'Claude session has multiple live bindings'
            elif agent and agent['status'] in ('idle', 'done'):
                # Requery exact pane immediately before durable intent. No atomic Herdr guard exists.
                current = run('--session', agent['server'], 'agent', 'get', agent['pane'])['agent']
                identity = current.get('agent_session') or {}
                if current.get('agent') == 'claude' and current.get('pane_id') == agent['pane'] and current.get('terminal_id') == agent['terminal'] and identity.get('kind') == 'id' and identity.get('value') == agent['session'] and current.get('agent_status') in ('idle', 'done'):
                    source = transcript(agent)
                    with source.open('rb') as baseline:
                        info = os.fstat(baseline.fileno())
                else:
                    detail = 'Identity changed or agent not idle/done'
            elif agent:
                detail = 'Agent is not idle/done'
            state = 'unknown' if info else 'rejected'
            db.execute('INSERT INTO requests VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?)', (rid, thread, digest, state, 'Dispatch outcome unknown; never retry' if info else detail, encoded, str(source) if source else None, info.st_dev if info else None, info.st_ino if info else None, info.st_size if info else None, session_key))
            db.commit()  # Durable unknown BEFORE subprocess, even if this process dies next.
            if info:
                try:
                    run('--session', agent['server'], 'agent', 'prompt', agent['pane'], text)
                except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                    pass  # Attempted dispatch is never a retryable rejection.
                else:
                    db.execute("UPDATE requests SET state='submitted', detail='CLI acknowledged submission; not completion' WHERE request_id=?", (rid,))
            return self.public(db.execute('SELECT * FROM requests WHERE request_id=?', (rid,)).fetchone())


def serve(port, allowed, discover_all=False, enable_send=False, state_dir=None):
    journal = SubmissionJournal(state_dir) if enable_send else None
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

        def do_POST(self):
            if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token):
                return self.reply(401, {'error': 'Authentication required'})
            origin = self.headers.get('Origin')
            if origin and origin != 'http://' + self.headers.get('Host', ''):
                return self.reply(403, {'error': 'Cross-origin submission forbidden'})
            if origin:
                parsed_origin = urlsplit(origin)
                if parsed_origin.hostname not in ('localhost', '127.0.0.1') or parsed_origin.scheme != 'http':
                    return self.reply(403, {'error': 'Local origin required'})
            if self.headers.get('Sec-Fetch-Site') == 'cross-site':
                return self.reply(403, {'error': 'Cross-site submission forbidden'})
            if self.path != '/api/send' or not journal:
                return self.reply(403, {'error': 'Sending disabled'})
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 200000 or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                    return self.reply(400, {'error': 'Bounded JSON body required'})
                self.connection.settimeout(10)
                payload = json.loads(self.rfile.read(length))
                agents = [a for a in discover() if discover_all or a['session'] in allowed]
                return self.reply(200, {'submission': journal.send(payload, agents)})
            except (ValueError, UnicodeError):
                return self.reply(409, {'error': 'Invalid submission or request ID conflict; nothing retried'})
            except (OSError, KeyError, RuntimeError, sqlite3.Error, subprocess.TimeoutExpired):
                return self.reply(503, {'error': 'Submission unavailable; inspect status, do not resend'})

        def do_GET(self):
            parsed = urlsplit(self.path)
            if parsed.path.startswith('/api/'):
                if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token):
                    return self.reply(401, {'error': 'Authentication required'})
                if parsed.path == '/api/health':
                    return self.reply(200, {'status': 'ok', 'mode': 'read-only', 'capabilities': {'send_enabled': bool(journal), 'submission_mode': 'coordinated' if journal else 'disabled'}})
                try:
                    agents = [a for a in discover() if discover_all or a['session'] in allowed]
                    if parsed.path == '/api/threads':
                        return self.reply(200, {'send_enabled': bool(journal), 'threads': [{k: v for k, v in a.items() if k not in ('session', 'terminal')} for a in agents]})
                    if parsed.path == '/api/submission':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        if not any(a['id'] == key for a in agents):
                            return self.reply(404, {'error': 'Session ended, changed, or not allowed'})
                        return self.reply(200, {'send_enabled': bool(journal), 'submission': journal.status(key, next(a['session'] for a in agents if a['id'] == key)) if journal else None})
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
                except (OSError, ValueError, KeyError, RuntimeError, sqlite3.Error, subprocess.TimeoutExpired):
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
    print(f'Harken companion: http://127.0.0.1:{server.server_port}/#token={token}', flush=True)
    print(('Discovery enabled for this user: select a thread to read its transcript.' if discover_all else 'Only explicitly allowed sessions are exposed.') + (' Coordinated sending enabled: NOT fully safe; no atomic identity/draft guard. Avoid terminal typing and other controllers.' if journal else ' Sending is disabled.'), flush=True)
    server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4317)
    access = parser.add_mutually_exclusive_group(required=True)
    access.add_argument('--allow-session', action='append', default=[], help='Exact Claude session UUID; repeat to allow more')
    access.add_argument('--discover', action='store_true', help='Authorize discovery and selected-thread reading for this user\'s live Herdr Claude sessions')
    parser.add_argument('--enable-send', action='store_true', help='Opt into coordinated live submission (not fully safe)')
    parser.add_argument('--state-dir', help='Durable private directory outside HOME; required for sending')
    args = parser.parse_args()
    if args.enable_send and not args.state_dir:
        parser.error('--enable-send requires --state-dir on durable storage outside HOME')
    if any(not re.fullmatch(r'[a-f0-9-]{36}', s) for s in args.allow_session):
        parser.error('Invalid session UUID')
    serve(args.port, set(args.allow_session), args.discover, args.enable_send, args.state_dir)
