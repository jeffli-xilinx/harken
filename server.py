"""Harken companion: read-only by default, optional coordinated live submission."""
import argparse
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import secrets
import subprocess
import sqlite3
import stat
import threading
import uuid
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
# Explicit local loading also works under Python -I.
import importlib.util
_dictation_spec = importlib.util.spec_from_file_location('harken_dictation', ROOT / 'dictation.py')
dictation = importlib.util.module_from_spec(_dictation_spec)
_dictation_spec.loader.exec_module(dictation)
# Information-only, argument-free commands. Interactive/state-changing commands stay blocked.
SAFE_COMMANDS = frozenset(('/cost', '/context'))

CONFIRMED_COMMANDS = {'/clear': 'confirmed_clear', '/compact': 'confirmed_compact'}


def rename_argument(text):
    if not isinstance(text, str) or not text.startswith('/rename '):
        return None
    name = text[len('/rename '):]
    if not name or name != name.strip() or len(name.encode('utf-8')) > 120 or any(ord(c) < 32 or 127 <= ord(c) < 160 for c in name):
        return None
    return name


def command_envelope(content, expected, confirmed_clear=False, confirmed_compact=False):
    confirmed = (expected == '/clear' and confirmed_clear is True) or (expected == '/compact' and confirmed_compact is True)
    name = rename_argument(expected)
    if name is not None and isinstance(content, str):
        match = re.fullmatch(r'\s*<command-name>/rename</command-name>\s*<command-message>rename</command-message>\s*<command-args>([^<]*)</command-args>\s*', content)
        return bool(match and match.group(1) == name)
    if (expected not in SAFE_COMMANDS and not confirmed) or not isinstance(content, str):
        return False
    match = re.fullmatch(r'\s*<command-name>(/[^<]+)</command-name>\s*<command-message>[^<]*</command-message>\s*<command-args>\s*</command-args>\s*', content)
    return bool(match and match.group(1) == expected)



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
    model = None
    model_timestamp = None
    for row in chain:
        message = row.get('message') or {}
        candidate = message.get('model') if isinstance(message, dict) else None
        if row.get('type') == 'assistant' and isinstance(candidate, str) and candidate.strip() and candidate != '<synthetic>':
            model = candidate
            model_timestamp = row.get('timestamp')
            break
    activity = None
    for row in chain:
        content = (row.get('message') or {}).get('content', [])
        if row.get('type') == 'assistant' and isinstance(content, list):
            tools = [b for b in content if isinstance(b, dict) and b.get('type') == 'tool_use']
            if tools:
                tool = tools[-1]
                inputs = tool.get('input') or {}
                description = inputs.get('description') if isinstance(inputs, dict) else None
                activity = {'id': row['uuid'], 'text': ('Tool: ' + str(tool.get('name', 'unknown')) + (' - ' + description if isinstance(description, str) else ''))[:200], 'timestamp': row.get('timestamp')}
                break
            texts = [b.get('text', '') for b in content if isinstance(b, dict) and b.get('type') == 'text']
            if any(texts):
                activity = {'id': row['uuid'], 'text': 'Assistant update: ' + ' '.join(texts)[:180], 'timestamp': row.get('timestamp')}
                break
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
            messages.append({'id': row['uuid'], 'role': row['type'], 'text': text[:64000],
                             'timestamp': row.get('timestamp') if isinstance(row.get('timestamp'), str) else None})
    return {'messages': messages[-limit:], 'activity': activity, 'model': model, 'model_timestamp': model_timestamp,
            'model_source': 'last-assistant-response' if model else None,
            'bounded': bool(start or len(messages) > limit),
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

            db.execute('CREATE TABLE IF NOT EXISTS queues (thread TEXT PRIMARY KEY, session_key TEXT NOT NULL, paused INTEGER NOT NULL, reason TEXT NOT NULL, heartbeat REAL NOT NULL)')
            columns = {r[1] for r in db.execute('PRAGMA table_info(queues)')}
            if 'last_request' not in columns:
                db.execute('ALTER TABLE queues ADD COLUMN last_request TEXT')
                db.execute('ALTER TABLE queues ADD COLUMN busy_seen INTEGER NOT NULL DEFAULT 0')
            if 'continue_when_disconnected' not in columns:
                db.execute('ALTER TABLE queues ADD COLUMN continue_when_disconnected INTEGER NOT NULL DEFAULT 1')
            db.execute('CREATE TABLE IF NOT EXISTS queue_items (id TEXT PRIMARY KEY, thread TEXT NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL)')
            db.execute("UPDATE queues SET paused=1, reason='Companion restarted; explicit resume required', heartbeat=0")

    def queue_status(self, thread):
        # Read-only: GET never reconciles, dispatches, or refreshes a heartbeat.
        with self.lock, self.connect() as db:
            row = db.execute('SELECT * FROM queues WHERE thread=?', (thread,)).fetchone()
            items = [dict(r) for r in db.execute("SELECT * FROM queue_items WHERE thread=? AND state IN ('queued','claimed','unknown','rejected') ORDER BY (state IN ('queued','claimed')) DESC, rowid LIMIT 40", (thread,))]
            value = dict(row) if row else dict(thread=thread, paused=True, reason='No queue', heartbeat=0)
            unresolved = db.execute("SELECT state FROM requests WHERE (thread=? OR session_key=?) AND state IN ('submitted','unknown') ORDER BY rowid DESC LIMIT 1", (thread, row['session_key'] if row else '')).fetchone()
            if unresolved:
                value['reason'] = 'Waiting for prior delivery confirmation (' + unresolved['state'] + ')'
            value.pop('session_key', None)
            if not unresolved and value.get('last_request') and not value.get('busy_seen') and not value['paused']:
                value['reason'] = 'Waiting to observe previous turn working then idle; receipt alone is insufficient'
            if not value.get('continue_when_disconnected', True) and time.time() - value['heartbeat'] > 10:
                value.update(paused=True, reason='Client disconnected; explicit resume required')
            return dict(value, items=items)

    def queue_action(self, payload, agents, *, internal=False):
        if not isinstance(payload, dict):
            raise ValueError('Expected queue object')
        action = payload.get('action')
        fields = {'enqueue': {'item_id', 'text'}, 'edit': {'item_id', 'text'}, 'remove': {'item_id'},
                  'resume': set(), 'pause': set(), 'sendnext': set(), 'tick': set(), 'configure': {'background'}}
        if action not in fields or set(payload) != {'action', 'thread'} | fields[action]:
            raise ValueError('Invalid queue action')
        if action == 'configure' and type(payload['background']) is not bool:
            raise ValueError('Background must be a boolean')
        thread = payload['thread']
        if not isinstance(thread, str) or not re.fullmatch('[a-f0-9]{64}', thread):
            raise ValueError('Invalid thread')
        if 'item_id' in payload:
            if not isinstance(payload['item_id'], str) or str(uuid.UUID(payload['item_id'])) != payload['item_id']:
                raise ValueError('Invalid item ID')
        if 'text' in payload:
            text = payload['text']
            if not isinstance(text, str) or not text.strip() or len(text.encode()) > 32768 or text.lstrip().startswith(('/', '<')) or any(ord(c) < 32 and c not in '\n\t' or 127 <= ord(c) < 160 for c in text):
                raise ValueError('Queue accepts ordinary bounded text only')
        with self.lock:
            with self.connect() as db:
                db.execute('BEGIN IMMEDIATE')
                q = db.execute('SELECT * FROM queues WHERE thread=?', (thread,)).fetchone()
                agent = next((a for a in agents if a['id'] == thread), None)
                if not q:
                    if action != 'enqueue' or not agent or sum(a['session'] == agent['session'] for a in agents) != 1:
                        raise ValueError('Verified unique identity required')
                    db.execute('INSERT INTO queues (thread,session_key,paused,reason,heartbeat) VALUES (?,?,0,?,?)', (thread, agent['session'], 'Ready', time.time()))
                    q = db.execute('SELECT * FROM queues WHERE thread=?', (thread,)).fetchone()
                unsafe = not agent or agent['session'] != q['session_key'] or sum(a['session'] == q['session_key'] for a in agents) != 1
                reason = 'Identity changed or ambiguous' if unsafe else 'Client disconnected; explicit resume required' if not q['continue_when_disconnected'] and time.time() - q['heartbeat'] > 10 else 'Approval or uncertain agent status' if agent['status'] not in ('idle', 'done', 'working', 'running') else None
                pending = db.execute("SELECT * FROM requests WHERE (thread=? OR session_key=? OR session_key='') AND state IN ('unknown','submitted')", (thread, q['session_key'])).fetchone()
                pending = self.reconcile(db, pending)
                if agent and agent['status'] in ('working', 'running'):
                    db.execute('UPDATE queues SET busy_seen=1 WHERE thread=?', (thread,))
                if pending and pending['state'] == 'unknown':
                    reason = 'Unknown delivery; inspect terminal, never replay'
                if reason:
                    db.execute('UPDATE queues SET paused=1, reason=? WHERE thread=?', (reason, thread))
                latest = db.execute('SELECT request_id FROM requests WHERE session_key=? ORDER BY rowid DESC LIMIT 1', (q['session_key'],)).fetchone()
                if latest and latest['request_id'] != q['last_request']:
                    db.execute('UPDATE queues SET last_request=?, busy_seen=? WHERE thread=?', (latest['request_id'], int(bool(agent) and agent['status'] in ('working', 'running')), thread))
                if action in ('enqueue', 'edit', 'remove'):
                    item = db.execute('SELECT * FROM queue_items WHERE id=?', (payload['item_id'],)).fetchone()
                    if action == 'enqueue':
                        if unsafe:
                            raise ValueError('Identity changed')
                        if item:
                            if item['thread'] != thread or item['text'] != payload['text']:
                                raise ValueError('Queue item conflict')
                        else:
                            count = db.execute("SELECT count(*) FROM queue_items i JOIN queues q ON q.thread=i.thread WHERE q.session_key=? AND i.state IN ('queued','claimed')", (q['session_key'],)).fetchone()[0]
                            if count >= 20:
                                raise ValueError('Queue full')
                            db.execute("INSERT INTO queue_items VALUES (?,?,?,'queued')", (payload['item_id'], thread, payload['text']))
                    else:
                        if not item or item['thread'] != thread or item['state'] != 'queued':
                            raise ValueError('Only queued items can be changed')
                        if action == 'edit':
                            db.execute('UPDATE queue_items SET text=? WHERE id=?', (payload['text'], payload['item_id']))
                        else:
                            db.execute("UPDATE queue_items SET state='removed' WHERE id=?", (payload['item_id'],))
                if action == 'configure':
                    db.execute('UPDATE queues SET continue_when_disconnected=? WHERE thread=?', (int(payload['background']), thread))
                if action == 'pause':
                    db.execute("UPDATE queues SET paused=1, reason='Paused by user' WHERE thread=?", (thread,))
                if action == 'resume' and not unsafe and agent['status'] in ('idle', 'done', 'working', 'running') and not (pending and pending['state'] == 'unknown'):
                    # A crash after claiming is intentionally not replayable, even without a request row.
                    if not db.execute("SELECT 1 FROM queue_items WHERE thread=? AND state='claimed'", (thread,)).fetchone():
                        db.execute("UPDATE queues SET paused=0, reason='Ready' WHERE thread=?", (thread,))
                if not internal and action in ('tick', 'resume', 'enqueue'):
                    db.execute('UPDATE queues SET heartbeat=? WHERE thread=?', (time.time(), thread))
                q = db.execute('SELECT * FROM queues WHERE thread=?', (thread,)).fetchone()
                item = None
                if action in ('tick', 'sendnext') and not q['paused'] and not unsafe and agent['status'] in ('idle', 'done') and not (pending and pending['state'] in ('submitted', 'unknown')) and (not q['last_request'] or q['busy_seen']):
                    if db.execute("SELECT 1 FROM queue_items WHERE thread=? AND state='claimed'", (thread,)).fetchone():
                        db.execute("UPDATE queues SET paused=1, reason='Uncertain claimed item; inspect terminal' WHERE thread=?", (thread,))
                    else:
                        item = db.execute("SELECT * FROM queue_items WHERE thread=? AND state='queued' ORDER BY rowid LIMIT 1", (thread,)).fetchone()
                        if item:
                            db.execute("UPDATE queue_items SET state='claimed' WHERE id=?", (item['id'],))
                            db.execute('UPDATE queues SET last_request=?, busy_seen=0 WHERE thread=?', (item['id'], thread))
            # Claim committed before send; no SQLite transaction held across journal.send.
            if item:
                try:
                    result = self.send(dict(request_id=item['id'], thread=thread, text=item['text']), agents)
                except Exception:
                    with self.connect() as db:
                        db.execute("UPDATE queues SET paused=1, reason='Dispatch uncertain; inspect terminal' WHERE thread=?", (thread,))
                    raise
                with self.connect() as db:
                    db.execute('UPDATE queue_items SET state=? WHERE id=?', (result['state'], item['id']))
                    if result['state'] not in ('submitted', 'observed'):
                        db.execute("UPDATE queues SET paused=1, reason='Dispatch not confirmed; never replay' WHERE thread=?", (thread,))
            return self.queue_status(thread)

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
                    if not isinstance(item, dict) or item.get('type') != 'user' or item.get('isSidechain'):
                        continue
                    content = (item.get('message') or {}).get('content')
                    if item.get('isMeta'):
                        name = rename_argument(json.loads(row['payload'])['text'])
                        expected_notice = '<system-reminder>\nThe user named this session ' + json.dumps(name, ensure_ascii=False) + ". This may indicate the session's focus or intent.\n</system-reminder>" if name else None
                        if expected_notice and content == expected_notice and item.get('uuid'):
                            db.execute("UPDATE requests SET state='observed', detail='Matching session rename notification observed', observed_uuid=? WHERE request_id=?", (item['uuid'], row['request_id']))
                            return db.execute('SELECT * FROM requests WHERE request_id=?', (row['request_id'],)).fetchone()
                        continue
                    if isinstance(content, list) and content and all(isinstance(b, dict) and b.get('type') == 'text' for b in content):
                        content = '\n'.join(b.get('text', '') for b in content)
                    if not isinstance(content, str):
                        continue
                    # Claude may encode a pasted prompt in one complete transport wrapper.
                    # Unwrap only an exact, whole-record matching-ID envelope, never substrings.
                    pasted = re.fullmatch(r'\s*<pasted_content id="([A-Za-z0-9_-]{1,64})">\n([\s\S]*)\n</pasted_content id="\1">\s*', content)
                    if pasted:
                        content = pasted.group(2)
                    # Match the FIRST ordinary user turn; never skip interleaving.
                    payload = json.loads(row['payload'])
                    matches = command_envelope(content, payload['text'], payload.get('confirmed_clear', False), payload.get('confirmed_compact', False))
                    if payload['text'] not in CONFIRMED_COMMANDS:
                        matches = matches or content.strip() == payload['text'].strip()
                    if matches and item.get('uuid'):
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
        if not isinstance(payload, dict):
            raise ValueError('Expected submission object')
        text = payload.get('text')
        confirmation = CONFIRMED_COMMANDS.get(text) if isinstance(text, str) else None
        expected = {'request_id', 'thread', 'text'} | ({confirmation} if confirmation else set())
        if set(payload) != expected or (confirmation and payload.get(confirmation) is not True):
            raise ValueError('Exact /clear or /compact requires its own explicit confirmation')
        rid, thread, text = (payload[k] for k in ('request_id', 'thread', 'text'))
        if not isinstance(rid, str) or not re.fullmatch(r'[a-f0-9-]{36}', rid):
            raise ValueError('Invalid request ID')
        uuid.UUID(rid)
        if not isinstance(thread, str) or not re.fullmatch(r'[a-f0-9]{64}', thread):
            raise ValueError('Invalid thread')
        if not isinstance(text, str) or not text.strip() or len(text.encode('utf-8')) > 32768 or (text.lstrip().startswith('<') or (text.lstrip().startswith('/') and text not in SAFE_COMMANDS and not confirmation and rename_argument(text) is None)) or any(ord(c) < 32 and c not in '\n\t' or 127 <= ord(c) < 160 for c in text):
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


class QueueScheduler:
    """Companion-owned drain; browser requests are not required for progression."""
    def __init__(self, journal, discover_agents, interval=2):
        self.journal = journal
        self.discover_agents = discover_agents
        self.interval = interval
        self.stopped = threading.Event()
        self.worker = threading.Thread(target=self._run, name='queue-drain', daemon=True)

    def drain_once(self):
        with self.journal.lock, self.journal.connect() as db:
            threads = [r['thread'] for r in db.execute('SELECT thread FROM queues WHERE paused=0')]
        if not threads:
            return
        agents = self.discover_agents()
        for thread in threads:
            if self.stopped.is_set():
                break
            try:
                self.journal.queue_action({'action': 'tick', 'thread': thread}, agents, internal=True)
            except Exception:
                logging.getLogger(__name__).warning('Queue drain unavailable; no automatic retry of claimed items')

    def _run(self):
        while not self.stopped.wait(self.interval):
            try:
                self.drain_once()
            except Exception:
                logging.getLogger(__name__).warning('Queue discovery unavailable')

    def start(self):
        self.worker.start()

    def stop(self):
        self.stopped.set()
        self.worker.join()


def serve(port, allowed, discover_all=False, enable_send=False, state_dir=None):
    journal = SubmissionJournal(state_dir) if enable_send else None
    token = secrets.token_urlsafe(32)
    dictation_slot = threading.BoundedSemaphore(1)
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
            if self.path == '/api/dictation':
                try:
                    length = int(self.headers.get('Content-Length', '0'))
                    if not 0 < length <= dictation.MAX_BODY or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                        return self.reply(400, {'error': 'Bounded JSON body required'})
                    self.connection.settimeout(15)
                    payload = json.loads(self.rfile.read(length))
                    if not dictation_slot.acquire(blocking=False):
                        return self.reply(429, {'error': 'A transcription is already in progress. No request queued.'})
                    try:
                        result = dictation.transcribe(payload)
                    finally:
                        dictation_slot.release()
                    return self.reply(200, result)
                except (ValueError, UnicodeError):
                    return self.reply(400, {'error': 'Invalid dictation payload (10 MiB audio; vocabulary 1000 bytes / 80 words)'})
                except (dictation.Unavailable, OSError):
                    return self.reply(503, {'error': 'Transcription unavailable; check host configuration or provider status. No automatic retry.'})
            if self.path not in ('/api/send', '/api/queue') or not journal:
                return self.reply(403, {'error': 'Sending disabled'})
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 200000 or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                    return self.reply(400, {'error': 'Bounded JSON body required'})
                self.connection.settimeout(10)
                payload = json.loads(self.rfile.read(length))
                agents = [a for a in discover() if discover_all or a['session'] in allowed]
                if self.path == '/api/queue':
                    return self.reply(200, {'queue': journal.queue_action(payload, agents)})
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
                if parsed.path == '/api/dictation/providers' and not parsed.query:
                    return self.reply(200, dictation.providers())
                if parsed.path == '/api/health':
                    return self.reply(200, {'status': 'ok', 'mode': 'read-only', 'capabilities': {'send_enabled': bool(journal), 'submission_mode': 'coordinated' if journal else 'disabled'}})
                try:
                    agents = [a for a in discover() if discover_all or a['session'] in allowed]
                    if parsed.path == '/api/threads':
                        return self.reply(200, {'send_enabled': bool(journal), 'queue_enabled': bool(journal), 'threads': [{k: v for k, v in a.items() if k not in ('session', 'terminal')} for a in agents]})
                    if parsed.path == '/api/queue':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        if not re.fullmatch('[a-f0-9]{64}', key) or not journal:
                            return self.reply(404, {'error': 'Queue unavailable'})
                        return self.reply(200, {'queue': journal.queue_status(key)})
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
                     '/favicon.svg': ('favicon.svg', 'image/svg+xml'),
                     '/favicon.png': ('favicon.png', 'image/png'),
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
    scheduler = QueueScheduler(journal, lambda: [a for a in discover() if discover_all or a['session'] in allowed]) if journal else None
    try:
        if scheduler:
            scheduler.start()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        if scheduler:
            scheduler.stop()
        server.server_close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', action='version', version='harken-server 0.1.0')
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


if __name__ == '__main__':
    main()
