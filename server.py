"""Harken server: read-only by default, optional coordinated live submission."""
import argparse
import hashlib
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import secrets
import subprocess
import sqlite3
import stat
import sys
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
_attachment_spec = importlib.util.spec_from_file_location('harken_attachments', ROOT / 'attachments.py')
attachments = importlib.util.module_from_spec(_attachment_spec)
_attachment_spec.loader.exec_module(attachments)
# Built-in commands keep their dedicated argument/confirmation rules.
SAFE_COMMANDS = frozenset(('/cost', '/context', '/clear'))
CONFIRMED_COMMANDS = {'/compact': 'confirmed_compact'}
SKILL_NAME = re.compile(r'/[A-Za-z0-9][A-Za-z0-9_-]*(?::[A-Za-z0-9][A-Za-z0-9_-]*)*')
# Personal skills must not turn terminal lifecycle/configuration controls into
# unrestricted commands. Names are matched case-insensitively for reservation.
RESERVED_COMMANDS = frozenset(('clear', 'compact', 'cost', 'context', 'rename', 'model',
    'exit', 'quit', 'help', 'status', 'config', 'settings', 'permissions', 'permission',
    'allowed-tools', 'add-dir', 'agents', 'mcp', 'plugin', 'plugins', 'hooks', 'init',
    'login', 'logout', 'ide', 'terminal-setup', 'vim', 'sandbox', 'resume', 'fork',
    'rewind', 'reset', 'restore', 'teleport', 'remote-control', 'remote-env', 'export',
    'feedback', 'bug', 'doctor', 'release-notes', 'theme', 'output-style', 'memory',
    'plan', 'fast', 'voice', 'tasks', 'todos', 'usage', 'upgrade', 'install-github-app',
    'install-slack-app', 'keybindings', 'keybindings-help', 'desktop', 'mobile'))


def validate_allowed_skills(values):
    if not isinstance(values, (list, tuple, set, frozenset)) or len(values) > 64:
        raise ValueError('Allow at most 64 exact personal skill names')
    for name in values:
        if (not isinstance(name, str) or len(name) > 81 or not SKILL_NAME.fullmatch(name)
                or name[1:].lower() in RESERVED_COMMANDS):
            raise ValueError('Use an exact personal skill name such as /review or /plugin:review; built-in commands and wildcards cannot be whitelisted')
    return frozenset(values)


CONFIG_ERROR = 'Invalid state-dir/config.json: use an owner-only JSON object with an allowed_skills list of at most 64 exact personal skill names (built-in commands/wildcards are forbidden) and an optional voice_gateway object (16 KiB maximum)'


def read_config(directory):
    """Optional owner-only config; None when absent. Startup fails closed on unsafe/invalid files."""
    path = Path(directory) / 'config.json'
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    except OSError:
        raise ValueError('Cannot read state-dir/config.json safely') from None
    try:
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
                raise ValueError('state-dir/config.json must be an owner-only regular file with mode 0600')
            data = stream.read(16385)
        if len(data) > 16384:
            raise ValueError('state-dir/config.json exceeds 16 KiB')
        def unique_keys(pairs):
            result = {}
            for key, value in pairs:
                if key in result:
                    raise ValueError('Duplicate config key')
                result[key] = value
            return result
        config = json.loads(data, object_pairs_hook=unique_keys)
        if not isinstance(config, dict) or set(config) - {'allowed_skills', 'voice_gateway'} or not isinstance(config.get('allowed_skills', []), list):
            raise ValueError('Expected allowed_skills list')
        return config
    except (ValueError, UnicodeError, OSError):
        raise ValueError(CONFIG_ERROR) from None


def load_allowed_skills(directory):
    config = read_config(directory)
    if config is None:
        return frozenset()
    try:
        return validate_allowed_skills(config.get('allowed_skills', []))
    except ValueError:
        raise ValueError(CONFIG_ERROR) from None


def load_voice_gateway(directory):
    """The optional voice_gateway settings (URL, key, models) from state-dir/config.json, or None."""
    config = read_config(directory)
    if config is None or 'voice_gateway' not in config:
        return None
    try:
        return config['voice_gateway'] if dictation.validate_gateway(config['voice_gateway']) else None
    except ValueError as error:
        raise ValueError('Invalid voice_gateway in state-dir/config.json: ' + str(error)) from None


def skill_invocation(text, allowed_skills):
    """One exact slash token plus optional literal, single-line arguments."""
    if (not isinstance(text, str) or text != text.strip()
            or any(ord(c) < 32 or 127 <= ord(c) < 160 or ord(c) in (0x2028, 0x2029) for c in text)):
        return None
    name, separator, arguments = text.partition(' ')
    if name not in allowed_skills or (separator and (not arguments or arguments != arguments.strip())):
        return None
    return name, arguments


MODEL_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,199}')


def model_catalog(agent):
    """Configured picker rows, not a provider availability or billing probe."""
    paths = [Path.home() / '.claude/settings.json']
    project = agent.get('project')
    if isinstance(project, str) and Path(project).is_absolute():
        paths.extend(Path(project) / '.claude' / name for name in ('settings.json', 'settings.local.json'))
    picker = None
    try:
        for path in paths:
            if not path.exists():
                continue
            with path.open('rb') as stream:
                raw = stream.read(1024 * 1024 + 1)
            if len(raw) > 1024 * 1024:
                raise ValueError('Settings too large')
            settings = json.loads(raw)
            if not isinstance(settings, dict):
                raise ValueError('Invalid settings')
            if 'modelPicker' in settings:
                picker = settings['modelPicker']
        if not isinstance(picker, dict) or not isinstance(picker.get('options'), list) or len(picker['options']) > 200:
            raise ValueError('No configured picker')
        options, seen = [], set()
        for row in picker['options']:
            if not isinstance(row, dict) or not isinstance(row.get('model'), str) or not MODEL_ID.fullmatch(row['model']):
                raise ValueError('Invalid model row')
            if row['model'] in seen:
                continue
            seen.add(row['model'])
            options.append({'model': row['model'], 'label': str(row.get('label') or row['model'])[:200],
                            'description': str(row.get('description') or '')[:1000]})
        return {'options': options, 'source': 'configured-cli-picker',
                'replaces_builtins': picker.get('replaceBuiltInOptions') is True,
                'notice': 'Configured CLI models; availability and live session selection are not verified. Managed settings, CLI flags, or remote-host settings may differ.'}
    except (OSError, ValueError, TypeError):
        return {'options': [], 'source': None, 'replaces_builtins': False,
                'notice': 'No valid configured CLI model picker is available; no default catalog is invented.'}


def rename_argument(text):
    if not isinstance(text, str) or not text.startswith('/rename '):
        return None
    name = text[len('/rename '):]
    if not name or name != name.strip() or len(name.encode('utf-8')) > 120 or any(ord(c) < 32 or 127 <= ord(c) < 160 for c in name):
        return None
    return name


def parse_command_envelope(content):
    """One complete CLI envelope, exactly one of each tag, in either CLI order."""
    if not isinstance(content, str):
        return None
    fields, cursor = {}, 0
    for match in re.finditer(r'<(command-name|command-message|command-args)>([^<]*)</\1>', content):
        if content[cursor:match.start()].strip() or match[1] in fields:
            return None
        fields[match[1]] = match[2]
        cursor = match.end()
    if (set(fields) != {'command-name', 'command-message', 'command-args'}
            or content[cursor:].strip()
            or not re.fullmatch(r'/[A-Za-z0-9][A-Za-z0-9_:-]*', fields['command-name'])):
        return None
    return fields


def command_envelope(content, expected, confirmed_clear=False, confirmed_compact=False, allowed_skills=frozenset()):
    fields = parse_command_envelope(content)
    if not fields:
        return False
    command, arguments = fields['command-name'], fields['command-args']
    skill = skill_invocation(expected, allowed_skills)
    if skill:
        return (command, arguments) == skill
    confirmed = (expected == '/clear' and confirmed_clear is True) or (expected == '/compact' and confirmed_compact is True)
    if isinstance(expected, str) and expected.startswith('/model ') and MODEL_ID.fullmatch(expected[7:]):
        return command == '/model' and fields['command-message'] == 'model' and arguments == expected[7:]
    name = rename_argument(expected)
    if name is not None:
        return command == '/rename' and fields['command-message'] == 'rename' and arguments == name
    return (expected in SAFE_COMMANDS or confirmed) and command == expected and not arguments.strip()



def run(*args):
    result = subprocess.run(['herdr', *args], capture_output=True, text=True, timeout=8)
    if result.returncode:
        raise RuntimeError('Herdr query failed')
    return json.loads(result.stdout)['result']


def claude_integration_installed():
    """True/False from `herdr integration status`; None when it cannot be determined."""
    try:
        result = subprocess.run(['herdr', 'integration', 'status'], capture_output=True, text=True, timeout=8)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode:
        return None
    for line in result.stdout.splitlines():
        name, _, state = line.partition(':')
        if name.strip() == 'claude':
            return not state.strip().startswith('not installed')
    return None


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
        command = parse_command_envelope(text)
        if command:
            name, arguments = command['command-name'], command['command-args']
            messages.append({'id': row['uuid'], 'role': 'system', 'kind': 'command',
                             'text': name + (' ' + arguments.strip() if arguments.strip() else ''),
                             'timestamp': row.get('timestamp')})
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
        self.allowed_skills = load_allowed_skills(root)
        self.path = root / 'submissions.sqlite3'
        fd = os.open(self.path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        info = os.fstat(fd)
        os.close(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise ValueError('Journal must be a private owner-only regular file')
        self.lock = threading.RLock()
        self.evidence_secret = secrets.token_bytes(32)
        with self.connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS requests (request_id TEXT PRIMARY KEY, thread TEXT, digest TEXT, state TEXT, detail TEXT, payload TEXT, source TEXT, dev INTEGER, inode INTEGER, offset INTEGER, observed_uuid TEXT)')
            columns = {r[1] for r in db.execute('PRAGMA table_info(requests)')}
            if 'session_key' not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN session_key TEXT NOT NULL DEFAULT ''")
            if 'created_at' not in columns:
                db.execute('ALTER TABLE requests ADD COLUMN created_at REAL NOT NULL DEFAULT 0')
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pending_session ON requests(thread) WHERE state IN ('submitted','unknown')")
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pending_claude ON requests(session_key) WHERE state IN ('submitted','unknown') AND session_key != ''")

            # Older builds overstated same-process SID changes as proof of clear.
            db.execute("UPDATE requests SET state='context-changed',detail='Conversation changed after clear request; reset completion is not independently verified. Harken history retained.' WHERE state='context-cleared'")
            db.execute('CREATE TABLE IF NOT EXISTS interrupts (request_id TEXT PRIMARY KEY, thread TEXT NOT NULL, session_key TEXT NOT NULL, state TEXT NOT NULL, detail TEXT NOT NULL, created_at REAL NOT NULL)')
            db.execute('CREATE TABLE IF NOT EXISTS clear_bindings (thread TEXT PRIMARY KEY, server TEXT, pane TEXT, terminal TEXT, session TEXT, generation TEXT, deadline REAL NOT NULL DEFAULT 0)')
            db.execute('CREATE TABLE IF NOT EXISTS queues (thread TEXT PRIMARY KEY, session_key TEXT NOT NULL, paused INTEGER NOT NULL, reason TEXT NOT NULL, heartbeat REAL NOT NULL)')
            columns = {r[1] for r in db.execute('PRAGMA table_info(queues)')}
            if 'last_request' not in columns:
                db.execute('ALTER TABLE queues ADD COLUMN last_request TEXT')
                db.execute('ALTER TABLE queues ADD COLUMN busy_seen INTEGER NOT NULL DEFAULT 0')
            if 'continue_when_disconnected' not in columns:
                db.execute('ALTER TABLE queues ADD COLUMN continue_when_disconnected INTEGER NOT NULL DEFAULT 1')
            db.execute('CREATE TABLE IF NOT EXISTS reconciliation_audit (id INTEGER PRIMARY KEY, request_id TEXT, thread TEXT, old_state TEXT, evidence_token TEXT, candidate_uuid TEXT, decision TEXT, reason TEXT, timestamp REAL, prompt_hash TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS queue_items (id TEXT PRIMARY KEY, thread TEXT NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL)')
            if 'attachment_ids' not in {r[1] for r in db.execute('PRAGMA table_info(queue_items)')}:
                db.execute("ALTER TABLE queue_items ADD COLUMN attachment_ids TEXT NOT NULL DEFAULT '[]'")
            db.execute("UPDATE queues SET paused=1, reason='Harken server restarted; explicit resume required', heartbeat=0")

        self.attachments = attachments.Store(self)

    @staticmethod
    def process_generation(agent):
        """A terminal survives process replacement; require the same Claude process."""
        info = run('--session', agent['server'], 'pane', 'process-info', '--pane', agent['pane'])['process_info']
        processes = [p for p in info.get('foreground_processes', []) if p.get('name') == 'claude']
        if info.get('pane_id') != agent['pane'] or len(processes) != 1:
            raise ValueError('Unique Claude process required')
        pid = processes[0]['pid']
        if type(pid) is not int or pid <= 0:
            raise ValueError('Invalid Claude process')
        # Linux starttime prevents PID reuse from inheriting an old binding.
        start = Path('/proc', str(pid), 'stat').read_text().rsplit(')', 1)[1].split()[19]
        return str(pid) + ':' + start

    def bind_discovered(self, agents):
        """Follow only an acknowledged Harken /clear, never an arbitrary new SID."""
        agents = [dict(a) for a in agents]
        with self.lock, self.connect() as db:
            for row in db.execute('SELECT * FROM clear_bindings').fetchall():
                matches = [a for a in agents if (a['server'], a['pane'], a['terminal']) == (row['server'], row['pane'], row['terminal'])]
                if len(matches) != 1:
                    continue
                agent = matches[0]
                if agent['session'] != row['session']:
                    if row['deadline'] < time.time() or agent['status'] not in ('idle', 'done', 'working', 'running') or sum(a['session'] == agent['session'] for a in agents) != 1:
                        continue
                    try:
                        generation = self.process_generation(agent)
                    except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                        continue
                    if generation != row['generation']:
                        continue
                    db.execute('UPDATE clear_bindings SET session=?,deadline=0 WHERE thread=?', (agent['session'], row['thread']))
                    db.execute("UPDATE requests SET state='context-changed', detail='Conversation changed after clear request; reset completion is not independently verified. Harken history retained.' WHERE thread=? AND session_key=? AND state='context-clear-requested'", (row['thread'], row['session']))
                agent['id'] = row['thread']
        return agents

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
        ids = payload.get('attachment_ids', [])
        if 'attachment_ids' in payload and action == 'enqueue':
            fields['enqueue'] = fields['enqueue'] | {'attachment_ids'}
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
            if not isinstance(text, str) or (not text.strip() and not ids) or len(text.encode()) > 32768 or text.lstrip().startswith(('/', '<')) or any(ord(c) < 32 and c not in '\n\t' or 127 <= ord(c) < 160 for c in text):
                raise ValueError('Queue accepts ordinary bounded text only')
        if ids:
            self.attachments.prompt(thread, payload.get('text', ''), ids, agents)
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
                if action == 'resume' and agent and agent['session'] != q['session_key']:
                    binding = db.execute('SELECT session FROM clear_bindings WHERE thread=?', (thread,)).fetchone()
                    has_attachments = db.execute("SELECT 1 FROM queue_items WHERE thread=? AND state IN ('queued','claimed') AND attachment_ids != '[]'", (thread,)).fetchone()
                    if binding and binding['session'] == agent['session'] and not has_attachments:
                        # Explicit Resume consents to ordinary queued text in the cleared context.
                        db.execute('UPDATE queues SET session_key=?,last_request=NULL,busy_seen=0 WHERE thread=?', (agent['session'], thread))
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
                            if item['thread'] != thread or item['text'] != payload['text'] or json.loads(item['attachment_ids']) != ids:
                                raise ValueError('Queue item conflict')
                        else:
                            count = db.execute("SELECT count(*) FROM queue_items i JOIN queues q ON q.thread=i.thread WHERE q.session_key=? AND i.state IN ('queued','claimed')", (q['session_key'],)).fetchone()[0]
                            if count >= 20:
                                raise ValueError('Queue full')
                            db.execute("INSERT INTO queue_items (id,thread,text,state,attachment_ids) VALUES (?,?,?,'queued',?)", (payload['item_id'], thread, payload['text'], json.dumps(ids)))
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
                        # Only an explicit Resume may release the manual-resolution barrier.
                        manual = db.execute("SELECT state FROM requests WHERE request_id=?", (q['last_request'],)).fetchone()
                        if manual and manual['state'] in ('acknowledged', 'closed-unresolved'):
                            db.execute('UPDATE queues SET busy_seen=1 WHERE thread=?', (thread,))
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
                    outgoing = dict(request_id=item['id'], thread=thread, text=item['text'])
                    if json.loads(item['attachment_ids']):
                        outgoing['attachment_ids'] = json.loads(item['attachment_ids'])
                    result = self.send(outgoing, agents)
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
        # Expire uncertainty, never replay it or label it as confirmed delivery.
        # Preserve request IDs/digests so duplicate submissions stay non-replayable.
        if 'created_at' in {r[1] for r in db.execute('PRAGMA table_info(requests)')}:
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='queue_items'").fetchone():
                db.execute("UPDATE queue_items SET state='discarded' WHERE id IN (SELECT request_id FROM requests WHERE state IN ('submitted','unknown') AND created_at < ?)", (time.time() - 30,))
            db.execute("UPDATE requests SET state='discarded', detail='Unconfirmed receipt discarded after timeout; not resent and delivery unproven' WHERE state IN ('submitted','unknown') AND created_at < ?", (time.time() - 30,))
            db.commit()
        return db

    @staticmethod
    def public(row):
        if not row:
            return None
        result = {k: row[k] for k in ('request_id', 'thread', 'state', 'detail', 'observed_uuid')}
        text = json.loads(row['payload']).get('text', '')
        if row['state'] in ('context-clear-requested', 'context-changed'):
            result['command'] = '/clear'
        if text.startswith('/model '):
            result.update(requested_model=text[7:], model_change_state='unverified')
        return result

    def reconcile(self, db, row):
        if not row or row['state'] not in ('submitted', 'unknown'):
            return row
        if not row['source']:
            return row  # First-turn transcript did not exist; timeout clears uncertainty.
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
                    matches = command_envelope(content, payload['text'], payload.get('confirmed_clear', False), payload.get('confirmed_compact', False), self.allowed_skills)
                    if payload['text'] not in CONFIRMED_COMMANDS:
                        matches = matches or content.strip() == payload['text'].strip()
                    if matches and item.get('uuid'):
                        db.execute("UPDATE requests SET state='observed', detail='Exact user text observed; not proof of completion', observed_uuid=? WHERE request_id=?", (item['uuid'], row['request_id']))
                        return db.execute('SELECT * FROM requests WHERE request_id=?', (row['request_id'],)).fetchone()
                    return row
        except OSError:
            pass
        return row

    def reconciliation_evidence(self, thread, agents, db=None):
        """Read only the pinned transcript and FIRST ordinary user turn. Never match loosely."""
        if not isinstance(thread, str) or not re.fullmatch('[a-f0-9]{64}', thread):
            raise ValueError('Invalid thread')
        if db is None:
            with self.lock, self.connect() as connection:
                return self.reconciliation_evidence(thread, agents, connection)
        agent = next((a for a in agents if a['id'] == thread), None)
        if not agent or sum(a['session'] == agent['session'] for a in agents) != 1:
            raise ValueError('Unique allowed session required')
        row = db.execute("SELECT * FROM requests WHERE thread=? AND state IN ('submitted','unknown') ORDER BY rowid DESC LIMIT 1", (thread,)).fetchone()
        if not row or row['session_key'] != agent['session'] or str(transcript(agent)) != row['source']:
            raise ValueError('Pending pinned session unavailable')
        candidates = []
        with open(row['source'], 'rb') as stream:
            info = os.fstat(stream.fileno())
            if (info.st_dev, info.st_ino) != (row['dev'], row['inode']) or info.st_size < row['offset']:
                raise ValueError('Transcript replaced or truncated')
            stream.seek(row['offset'])
            data = stream.read(4 * 1024 * 1024)
            for line in data.splitlines(keepends=True):
                if not line.endswith(b'\n'):
                    break
                try:
                    item = json.loads(line)
                except (ValueError, UnicodeDecodeError):
                    continue
                if not isinstance(item, dict) or item.get('type') != 'user' or item.get('isSidechain') or item.get('isMeta'):
                    continue
                if item.get('sessionId', agent['session']) != agent['session']:
                    raise ValueError('Wrong transcript session')
                content = (item.get('message') or {}).get('content')
                if isinstance(content, list) and content and all(isinstance(b, dict) and b.get('type') == 'text' and isinstance(b.get('text'), str) for b in content):
                    content = '\n'.join(b['text'] for b in content)
                if not isinstance(content, str):
                    continue
                pasted = re.fullmatch(r'\s*<pasted_content id="([A-Za-z0-9_-]{1,64})">\n([\s\S]*)\n</pasted_content id="\1">\s*', content)
                if pasted:
                    content = pasted.group(2)
                candidate_id = item.get('uuid')
                if not isinstance(candidate_id, str) or str(uuid.UUID(candidate_id)) != candidate_id or len(content.encode()) > 65536:
                    raise ValueError('Candidate invalid or too large')
                candidates.append(dict(uuid=candidate_id, text=content, timestamp=item.get('timestamp') if isinstance(item.get('timestamp'), str) else None))
                break  # Interleaving cannot be bypassed by choosing a later turn.
            after = os.fstat(stream.fileno())
            if (info.st_size, info.st_mtime_ns, info.st_ctime_ns) != (after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                raise ValueError('Transcript changed during review')
        evidence = dict(thread=thread, request_id=row['request_id'], state=row['state'], text=json.loads(row['payload'])['text'], candidates=candidates)
        binding = json.dumps([dict(row), evidence, info.st_size, info.st_mtime_ns, info.st_ctime_ns, agent['status'], hashlib.sha256(data).hexdigest()], sort_keys=True).encode()
        import hmac
        evidence['evidence_token'] = hmac.new(self.evidence_secret, binding, hashlib.sha256).hexdigest()
        return evidence

    def reconcile_submission(self, payload, agents):
        required = {'thread', 'request_id', 'evidence_token', 'decision', 'reason'}
        if not isinstance(payload, dict) or any(not isinstance(v, str) for v in payload.values()) or payload.get('decision') not in ('received', 'close-unresolved'):
            raise ValueError('Invalid reconciliation')
        received = payload['decision'] == 'received'
        if set(payload) != required | ({'candidate_uuid'} if received else set()):
            raise ValueError('Invalid reconciliation fields')
        reason = payload['reason']
        if not isinstance(reason, str) or not reason.strip() or len(reason.encode()) > 2000 or any(ord(c) < 32 for c in reason):
            raise ValueError('Explicit bounded reason required')
        with self.lock, self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            agent = next((a for a in agents if a['id'] == payload['thread']), None)
            if not agent or agent['status'] not in ('idle', 'done'):
                raise ValueError('Wait for idle before resolving')
            evidence = self.reconciliation_evidence(payload['thread'], agents, db)
            if payload['request_id'] != evidence['request_id'] or not isinstance(payload['evidence_token'], str) or not secrets.compare_digest(payload['evidence_token'], evidence['evidence_token']):
                raise ValueError('Stale evidence; review again')
            chosen = payload.get('candidate_uuid')
            if received and chosen not in [c['uuid'] for c in evidence['candidates']]:
                raise ValueError('Choose the reviewed first receipt')
            row = db.execute('SELECT * FROM requests WHERE request_id=?', (payload['request_id'],)).fetchone()
            state = 'acknowledged' if received else 'closed-unresolved'
            detail = 'User explicitly acknowledged receipt; not automatic observation or completion' if received else 'User closed unresolved delivery without resending; receipt unproven'
            db.execute('INSERT INTO reconciliation_audit (request_id,thread,old_state,evidence_token,candidate_uuid,decision,reason,timestamp,prompt_hash) VALUES (?,?,?,?,?,?,?,?,?)', (row['request_id'], row['thread'], row['state'], evidence['evidence_token'], chosen, payload['decision'], reason, time.time(), hashlib.sha256(evidence['text'].encode()).hexdigest()))
            db.execute('UPDATE requests SET state=?,detail=?,observed_uuid=? WHERE request_id=?', (state, detail, chosen, row['request_id']))
            db.execute("UPDATE queues SET paused=1,reason='Delivery manually resolved; explicit resume required',last_request=? WHERE thread=? OR session_key=?", (row['request_id'], row['thread'], row['session_key']))
            db.execute('UPDATE queue_items SET state=? WHERE id=?', (state, row['request_id']))
            return self.public(db.execute('SELECT * FROM requests WHERE request_id=?', (row['request_id'],)).fetchone())

    def status(self, thread, session_key=''):
        with self.lock, self.connect() as db:
            row = db.execute("SELECT * FROM requests WHERE thread=? OR ((session_key=? OR session_key='') AND state IN ('submitted','unknown')) ORDER BY (state IN ('submitted','unknown')) DESC, rowid DESC LIMIT 1", (thread, session_key)).fetchone()
            return self.public(self.reconcile(db, row))

    def context_clear_status(self, thread):
        """Retain the latest acknowledged clear independently of later prompts."""
        with self.lock, self.connect() as db:
            row = db.execute("SELECT * FROM requests WHERE thread=? AND state IN ('context-clear-requested','context-changed') ORDER BY rowid DESC LIMIT 1", (thread,)).fetchone()
            return self.public(row)

    def select_model(self, payload, agents):
        if not isinstance(payload, dict) or set(payload) != {'request_id', 'thread', 'model'}:
            raise ValueError('Exact model selection required')
        agent = next((a for a in agents if a['id'] == payload['thread']), None)
        model = payload['model']
        if not agent or not isinstance(model, str) or not MODEL_ID.fullmatch(model) or model not in {r['model'] for r in model_catalog(agent)['options']}:
            raise ValueError('Configured model and live identity required')
        with self.lock:
            with self.connect() as db:
                db.execute("UPDATE queues SET paused=1,reason='Model selection requested; inspect CLI selection before explicitly resuming' WHERE thread=? OR session_key=?", (agent['id'], agent['session']))
            return self.send({'request_id': payload['request_id'], 'thread': payload['thread'],
                              'text': '/model ' + model}, agents, _model_selection=True)

    def interrupt(self, payload, agents):
        """Pause queued work, pin a single Escape intent, never replay it."""
        if not isinstance(payload, dict) or set(payload) != {'thread', 'request_id'}:
            raise ValueError('Exact interrupt identifiers required')
        thread, rid = payload['thread'], payload['request_id']
        if (not isinstance(thread, str) or not re.fullmatch('[a-f0-9]{64}', thread)
                or not isinstance(rid, str) or str(uuid.UUID(rid)) != rid):
            raise ValueError('Invalid interrupt identifiers')
        with self.lock, self.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            prior = db.execute('SELECT * FROM interrupts WHERE request_id=?', (rid,)).fetchone()
            if prior:
                if prior['thread'] != thread:
                    raise ValueError('Interrupt request ID conflict')
                result = {k: prior[k] for k in ('request_id', 'thread', 'state', 'detail')}
            else:
                candidates = [a for a in agents if a['id'] == thread]
                agent = candidates[0] if len(candidates) == 1 else None
                session = agent['session'] if agent else ''
                # Commit a pause before checking/sending keys, under the same lock
                # as the scheduler. Even an unsuccessful stop cannot drain work.
                db.execute("UPDATE queues SET paused=1,reason='Stop agent requested; explicit Resume required' WHERE thread=? OR (session_key=? AND session_key!='')", (thread, session))
                if agent:
                    db.execute("INSERT OR IGNORE INTO queues (thread,session_key,paused,reason,heartbeat) VALUES (?,?,1,'Stop agent requested; explicit Resume required',0)", (thread, session))
                detail = 'Session changed, ended, ambiguous, or not working; Escape not sent'
                ready = False
                if agent and agent['status'] in ('working', 'running') and sum(a['session'] == session for a in agents) == 1:
                    recent = db.execute("SELECT 1 FROM interrupts WHERE session_key=? AND state IN ('requested','unknown') AND created_at>?", (session, time.time() - 5)).fetchone()
                    if recent:
                        detail = 'Recent interrupt already attempted; Escape not repeated'
                    else:
                        try:
                            current = run('--session', agent['server'], 'agent', 'get', agent['pane'])['agent']
                            identity = current.get('agent_session') or {}
                            ready = (current.get('agent') == 'claude' and current.get('pane_id') == agent['pane']
                                     and current.get('terminal_id') == agent['terminal'] and identity.get('kind') == 'id'
                                     and identity.get('value') == session and current.get('agent_status') in ('working', 'running'))
                        except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                            detail = 'Cannot verify current session; Escape not sent'
                result = dict(request_id=rid, thread=thread, state='unknown' if ready else 'rejected',
                              detail='Interrupt delivery unknown; never retry automatically' if ready else detail)
                db.execute('INSERT INTO interrupts VALUES (?,?,?,?,?,?)', (rid, thread, session, result['state'], result['detail'], time.time()))
                db.commit()  # Durable intent and pause precede the only key dispatch.
                if ready:
                    try:
                        run('--session', agent['server'], 'agent', 'send-keys', agent['pane'], 'esc')
                    except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                        pass
                    else:
                        result.update(state='requested', detail='Interrupt requested (one Escape). Queue paused; work already done is not undone.')
                        db.execute('UPDATE interrupts SET state=?,detail=? WHERE request_id=?', (result['state'], result['detail'], rid))
                db.commit()
            db.commit()  # Release BEGIN IMMEDIATE before queue_status opens a connection.
            return {'interrupt': result, 'queue': self.queue_status(thread)}

    def send(self, payload, agents, *, _model_selection=False):
        if not isinstance(payload, dict):
            raise ValueError('Expected submission object')
        payload = dict(payload)
        ids = payload.get('attachment_ids')
        original_text = payload.get('text')
        if ids is not None:
            payload['text'] = self.attachments.prompt(payload.get('thread'), payload.get('text'), ids, agents)
        text = payload.get('text')
        confirmation = CONFIRMED_COMMANDS.get(text) if isinstance(text, str) else None
        expected = {'request_id', 'thread', 'text'} | ({'attachment_ids'} if ids is not None else set()) | ({confirmation} if confirmation else set())
        if set(payload) != expected or (confirmation and payload.get(confirmation) is not True):
            raise ValueError('Exact /clear or /compact requires its own explicit confirmation')
        rid, thread, text = (payload[k] for k in ('request_id', 'thread', 'text'))
        if not isinstance(rid, str) or not re.fullmatch(r'[a-f0-9-]{36}', rid):
            raise ValueError('Invalid request ID')
        uuid.UUID(rid)
        if not isinstance(thread, str) or not re.fullmatch(r'[a-f0-9]{64}', thread):
            raise ValueError('Invalid thread')
        if not isinstance(text, str) or not text.strip() or len(text.encode('utf-8')) > 32768 or (text.lstrip().startswith('<') or (text.lstrip().startswith('/') and text not in SAFE_COMMANDS and not confirmation and not (_model_selection and text.startswith('/model ') and MODEL_ID.fullmatch(text[7:])) and rename_argument(text) is None and skill_invocation(text, self.allowed_skills) is None)) or any(ord(c) < 32 and c not in '\n\t' or 127 <= ord(c) < 160 for c in text):
            raise ValueError('Use plain text, at most 32 KiB; commands/control input are forbidden')
        if ids is not None:
            payload['original_text'] = original_text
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
            dispatch_ready = False
            if pending and pending['state'] in ('submitted', 'unknown'):
                detail = 'Unresolved request blocks this session'
            elif agent and sum(a['session'] == session_key for a in agents) != 1:
                detail = 'Claude session has multiple live bindings'
            elif agent and agent['status'] in ('idle', 'done'):
                # Requery exact pane immediately before durable intent. No atomic Herdr guard exists.
                current = run('--session', agent['server'], 'agent', 'get', agent['pane'])['agent']
                identity = current.get('agent_session') or {}
                if current.get('agent') == 'claude' and current.get('pane_id') == agent['pane'] and current.get('terminal_id') == agent['terminal'] and identity.get('kind') == 'id' and identity.get('value') == agent['session'] and current.get('agent_status') in ('idle', 'done'):
                    try:
                        source = transcript(agent)
                    except ValueError:
                        paths = list((Path.home() / '.claude/projects').glob('*/' + agent['session'] + '.jsonl'))
                        if paths:
                            raise  # Ambiguous transcripts are not a fresh-session case.
                    if source is not None:
                        with source.open('rb') as baseline:
                            info = os.fstat(baseline.fileno())
                    dispatch_ready = True
                else:
                    detail = 'Identity changed or agent not idle/done'
            elif agent:
                detail = 'Agent is not idle/done'
            state = 'unknown' if dispatch_ready else 'rejected'
            db.execute('INSERT INTO requests (request_id,thread,digest,state,detail,payload,source,dev,inode,offset,observed_uuid,session_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?,?)', (rid, thread, digest, state, 'Dispatch outcome unknown; never retry' if dispatch_ready else detail, encoded, str(source) if source else None, info.st_dev if info else None, info.st_ino if info else None, info.st_size if info else None, session_key, time.time()))
            db.commit()  # Durable unknown BEFORE subprocess, even if this process dies next.
            if dispatch_ready:
                generation = None
                if text == '/clear':
                    try:
                        generation = self.process_generation(agent)
                    except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                        pass  # Clear still works; identity continuation fails closed.
                    db.execute("UPDATE queues SET paused=1,reason='Context clear requested; old queued prompts are paused' WHERE thread=?", (thread,))
                    db.commit()
                try:
                    run('--session', agent['server'], 'agent', 'prompt', agent['pane'], text)
                except (OSError, ValueError, KeyError, RuntimeError, subprocess.TimeoutExpired):
                    pass  # Attempted dispatch is never a retryable rejection.
                else:
                    if text == '/clear':
                        db.execute("UPDATE requests SET state='context-clear-requested', detail='CLI accepted context clear; Harken history is unchanged' WHERE request_id=?", (rid,))
                        if generation:
                            db.execute('INSERT INTO clear_bindings (thread,server,pane,terminal,session,generation,deadline) VALUES (?,?,?,?,?,?,?) ON CONFLICT(thread) DO UPDATE SET session=excluded.session,generation=excluded.generation,deadline=excluded.deadline', (thread, agent['server'], agent['pane'], agent['terminal'], agent['session'], generation, time.time() + 120))
                    else:
                        db.execute("UPDATE requests SET state='submitted', detail='CLI acknowledged submission; not completion' WHERE request_id=?", (rid,))
            return self.public(db.execute('SELECT * FROM requests WHERE request_id=?', (rid,)).fetchone())


class QueueScheduler:
    """Harken server-owned drain; browser requests are not required for progression."""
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


def public_origin(value):
    """Accept one unambiguous HTTPS origin, never a URL or proxy header."""
    error = 'public origin must be https://hostname[:port] with no URL components'
    try:
        if not isinstance(value, str) or not value.isascii() or re.search(r'[\s%\\\\]', value):
            raise ValueError(error)
        parsed = urlsplit(value)
        if (parsed.scheme != 'https' or not value.startswith('https://') or not parsed.netloc
                or parsed.path or parsed.query or parsed.fragment or '?' in value or '#' in value
                or parsed.username is not None or parsed.password is not None):
            raise ValueError(error)
        host = parsed.hostname
        if not host or parsed.netloc.endswith(':'):
            raise ValueError(error)
        try:
            address = ipaddress.ip_address(host)
            authority = '[' + address.compressed + ']' if address.version == 6 else str(address)
        except ValueError:
            if (len(host) > 253 or not re.fullmatch(r'[A-Za-z0-9.-]+', host)
                    or all(c.isdigit() or c == '.' for c in host)
                    or any(not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', label) for label in host.split('.'))):
                raise ValueError(error)
            authority = host.lower()
        port = parsed.port
        # urlsplit tolerates junk after an IPv6 closing bracket; reject it.
        if ':' in host and not re.fullmatch(r'\[[0-9A-Fa-f:.]+\](?::[0-9]+)?', parsed.netloc):
            raise ValueError(error)
        if port is not None and not 1 <= port <= 65535:
            raise ValueError(error)
        return 'https://' + authority + (':' + str(port) if port not in (None, 443) else '')
    except (ValueError, TypeError) as exc:
        raise argparse.ArgumentTypeError(error) from exc


def terminal_qr(url, module):
    """Render locally using ASCII only; the QR contains the private token URL."""
    code = module.QRCode(border=4)
    code.add_data(url)
    code.make(fit=True)
    # ASCII avoids terminal-specific block glyphs; scan contrast depends on theme.
    for row in code.get_matrix():
        print(''.join('##' if cell else '  ' for cell in row), flush=True)


def save_qr_svg(url, module, destination):
    """Atomically replace a user-owned QR file, keeping token contents private."""
    code = module.QRCode(border=4, error_correction=module.constants.ERROR_CORRECT_L)
    code.add_data(url); code.make(fit=True)
    matrix = code.get_matrix(); size = len(matrix)
    cells = ''.join(f'M{x},{y}h1v1h-1z' for y, row in enumerate(matrix) for x, cell in enumerate(row) if cell)
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 {size} {size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="{cells}" fill="black"/></svg>'
    path = Path(destination)
    if not path.is_absolute() or path.is_symlink() or path.resolve().is_relative_to(Path.home().resolve()):
        raise ValueError('--qr-file must be an absolute path outside HOME, not a symlink')
    if path.exists():
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise ValueError('--qr-file must be a user-owned regular file')
    import tempfile
    fd, temporary = tempfile.mkstemp(prefix='.harken-qr-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(svg)
            stream.flush(); os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def serve(port, allowed, discover_all=False, enable_send=False, state_dir=None, public=None, qr=False, qr_file=None):
    if public is not None:
        public = public_origin(public)
    qr_module = None
    if qr or qr_file:
        try:
            import qrcode as qr_module
        except ImportError as exc:
            raise ValueError('--qr requires the optional harken-server[qr] extra') from exc
    if state_dir:
        dictation.configure_gateway(load_voice_gateway(state_dir))
    journal = SubmissionJournal(state_dir) if enable_send else None
    def live_agents():
        agents = discover()
        if journal:
            agents = journal.bind_discovered(agents)
        return [a for a in agents if discover_all or a['session'] in allowed or any(
            hashlib.sha256('\0'.join([a['server'], a['pane'], a['terminal'], sid]).encode()).hexdigest() == a['id']
            for sid in allowed)]

    token = secrets.token_urlsafe(32)
    dictation_slot = threading.BoundedSemaphore(1)
    speech_slot = threading.BoundedSemaphore(2)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # Never log URLs, tokens, or conversation data.

        def reply(self, status, data, kind='application/json'):
            body = json.dumps(data).encode() if kind == 'application/json' else data
            try:
                self.send_response(status)
                self.send_header('Content-Type', kind)
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.send_header('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
                self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
                self.end_headers()
                self.wfile.write(body)
            except (ConnectionError, TimeoutError):
                # Navigation, suspended mobile tabs, and SSH tunnel changes can
                # close the socket mid-response. Never reply again or replay work.
                self.close_connection = True

        def valid_host(self):
            # Never derive trust from Host or forwarded headers.
            return self.headers.get_all('Host', []) in [[host] for host in allowed_hosts]

        def do_POST(self):
            if not self.valid_host():
                return self.reply(403, {'error': 'Host forbidden'})
            if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token):
                return self.reply(401, {'error': 'Authentication required'})
            origin = self.headers.get('Origin')
            if (len(self.headers.get_all('Origin', [])) > 1
                    or (origin is not None and origin not in allowed_origins)
                    or (origin is None and self.headers.get('Sec-Fetch-Mode') in ('cors', 'same-origin', 'navigate'))):
                return self.reply(403, {'error': 'Cross-origin submission forbidden'})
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
            if self.path == '/api/speech':
                try:
                    length = int(self.headers.get('Content-Length', '0'))
                    if not 0 < length <= dictation.SPEECH_MAX_BODY or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                        return self.reply(400, {'error': 'Bounded JSON body required'})
                    self.connection.settimeout(15)
                    payload = json.loads(self.rfile.read(length))
                    if not speech_slot.acquire(blocking=False):
                        return self.reply(429, {'error': 'Read-back is busy. No request queued.'})
                    try:
                        result = dictation.speak(payload)
                    finally:
                        speech_slot.release()
                    return self.reply(200, result)
                except (ValueError, UnicodeError):
                    return self.reply(400, {'error': 'Invalid speech payload (1500 characters)'})
                except (dictation.Unavailable, OSError):
                    return self.reply(503, {'error': 'Read-back unavailable; check host configuration or gateway status. No automatic retry.'})
            if self.path == '/api/attachments' and journal:
                try:
                    length = int(self.headers.get('Content-Length', '0'))
                    if not 0 < length <= attachments.MAX_BODY or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                        return self.reply(400, {'error': 'Bounded JSON required (5 MiB screenshot)'})
                    self.connection.settimeout(15)
                    payload = json.loads(self.rfile.read(length))
                    agents = live_agents()
                    return self.reply(200, journal.attachments.upload(payload, agents))
                except (ValueError, UnicodeError) as exc:
                    return self.reply(400, {'error': str(exc)})
                except (OSError, sqlite3.Error, RuntimeError):
                    return self.reply(503, {'error': 'Screenshot storage unavailable; nothing sent'})
            if self.path not in ('/api/send', '/api/queue', '/api/reconcile', '/api/model', '/api/interrupt') or not journal:
                return self.reply(403, {'error': 'Sending disabled'})
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 200000 or self.headers.get('Transfer-Encoding') or self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                    return self.reply(400, {'error': 'Bounded JSON body required'})
                self.connection.settimeout(10)
                payload = json.loads(self.rfile.read(length))
                agents = live_agents()
                if self.path == '/api/interrupt':
                    return self.reply(200, journal.interrupt(payload, agents))
                if self.path == '/api/model':
                    return self.reply(200, {'submission': journal.select_model(payload, agents)})
                if self.path == '/api/reconcile':
                    return self.reply(200, {'submission': journal.reconcile_submission(payload, agents)})
                if self.path == '/api/queue':
                    return self.reply(200, {'queue': journal.queue_action(payload, agents)})
                return self.reply(200, {'submission': journal.send(payload, agents)})
            except (ValueError, UnicodeError):
                return self.reply(409, {'error': 'Invalid submission or request ID conflict; nothing retried'})
            except (OSError, KeyError, RuntimeError, sqlite3.Error, subprocess.TimeoutExpired):
                return self.reply(503, {'error': 'Submission unavailable; inspect status, do not resend'})

        def do_GET(self):
            if not self.valid_host():
                return self.reply(403, {'error': 'Host forbidden'})
            parsed = urlsplit(self.path)
            if parsed.path.startswith('/api/'):
                if not secrets.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + token):
                    return self.reply(401, {'error': 'Authentication required'})
                if parsed.path == '/api/dictation/providers' and not parsed.query:
                    return self.reply(200, dictation.providers())
                if parsed.path == '/api/health':
                    return self.reply(200, {'status': 'ok', 'mode': 'read-only', 'server_version': '0.2.3', 'protocol_version': 1, 'capabilities': {'send_enabled': bool(journal), 'submission_mode': 'coordinated' if journal else 'disabled'}})
                try:
                    agents = live_agents()
                    if parsed.path == '/api/threads':
                        return self.reply(200, {'send_enabled': bool(journal), 'queue_enabled': bool(journal), 'interrupt_enabled': bool(journal), 'attachments_enabled': bool(journal) and attachments.enabled(), 'allowed_skills': sorted(journal.allowed_skills) if journal else [], 'threads': [{k: v for k, v in a.items() if k not in ('session', 'terminal')} for a in agents]})
                    if parsed.path == '/api/models':
                        query = parse_qs(parsed.query)
                        if set(query) != {'thread'} or len(query['thread']) != 1:
                            raise ValueError('Exact thread required')
                        agent = next((a for a in agents if a['id'] == query['thread'][0]), None)
                        if not agent:
                            return self.reply(404, {'error': 'Session ended, changed, or not allowed'})
                        return self.reply(200, model_catalog(agent))
                    if parsed.path == '/api/reconciliation':
                        query = parse_qs(parsed.query)
                        if set(query) != {'thread'} or len(query['thread']) != 1 or not journal:
                            raise ValueError('Exact thread required')
                        return self.reply(200, {'evidence': journal.reconciliation_evidence(query['thread'][0], agents)})
                    if parsed.path == '/api/queue':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        if not re.fullmatch('[a-f0-9]{64}', key) or not journal:
                            return self.reply(404, {'error': 'Queue unavailable'})
                        return self.reply(200, {'queue': journal.queue_status(key)})
                    if parsed.path == '/api/submission':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        if not any(a['id'] == key for a in agents):
                            return self.reply(404, {'error': 'Session ended, changed, or not allowed'})
                        return self.reply(200, {'send_enabled': bool(journal), 'submission': journal.status(key, next(a['session'] for a in agents if a['id'] == key)) if journal else None, 'context_clear': journal.context_clear_status(key) if journal else None})
                    if parsed.path == '/api/messages':
                        key = parse_qs(parsed.query).get('thread', [''])[0]
                        agent = next((a for a in agents if a['id'] == key), None)
                        if not agent:
                            return self.reply(404, {'error': 'Session ended, changed, or not allowed'})
                        paths = list((Path.home() / '.claude/projects').glob('*/' + agent['session'] + '.jsonl'))
                        if not paths:
                            return self.reply(200, {'messages': [], 'model': None, 'model_source': None, 'activity': None, 'bounded': False, 'notice': '', 'transcript_pending': True})
                        if len(paths) != 1:
                            return self.reply(409, {'error': 'Transcript ambiguous'})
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
            try:
                content = (ROOT / 'ui' / name).read_bytes()
            except OSError:
                return self.reply(503, {'error': 'Installed UI files unavailable. Restart Harken server after upgrading; reinstall the wheel if this persists.'})
            return self.reply(200, content, kind)

    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    allowed_hosts = {f'127.0.0.1:{server.server_port}', f'localhost:{server.server_port}'}
    allowed_origins = {'http://' + host for host in allowed_hosts}
    if public:
        allowed_hosts.add(urlsplit(public).netloc)
        allowed_origins.add(public)
    origin = public or f'http://127.0.0.1:{server.server_port}'
    private_url = f'{origin}/#token={token}'
    print(f'Harken server: {private_url}', flush=True)
    if qr_file:
        try:
            save_qr_svg(private_url, qr_module, qr_file)
        except (OSError, ValueError):
            server.server_close()
            raise ValueError('Cannot write private QR file; choose a user-owned regular file path outside HOME') from None
        print('Private QR image saved to: ' + str(qr_file), flush=True)
    elif qr_module:
        terminal_qr(private_url, qr_module)
    print(('Discovery enabled for this user: select a thread to read its transcript.' if discover_all else 'Only explicitly allowed sessions are exposed.') + (' Coordinated sending enabled: NOT fully safe; no atomic identity/draft guard. Avoid terminal typing and other controllers.' if journal else ' Sending is disabled.'), flush=True)
    if claude_integration_installed() is False:
        print('WARNING: the Herdr Claude integration is not installed, so Herdr reports no session IDs and Harken will list no threads. '
              'Run "herdr integration install claude", then restart or resume your Claude sessions.', file=sys.stderr, flush=True)
    scheduler = QueueScheduler(journal, lambda: live_agents()) if journal else None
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
    parser.add_argument('--version', action='version', version='harken-server 0.2.3')
    parser.add_argument('--port', type=int, default=4317)
    parser.add_argument('--public-origin', type=public_origin, help='Explicit HTTPS browser origin behind a VPN-only reverse proxy; Harken server remains on loopback')
    access = parser.add_mutually_exclusive_group(required=True)
    access.add_argument('--allow-session', action='append', default=[], help='Exact Claude session UUID; repeat to allow more')
    access.add_argument('--discover', action='store_true', help='Authorize discovery and selected-thread reading for this user\'s live Herdr Claude sessions')
    parser.add_argument('--enable-send', action='store_true', help='Opt into coordinated live submission (not fully safe)')
    parser.add_argument('--state-dir', help='Durable private directory outside HOME; required for sending; optional config.json sets allowed_skills and voice_gateway')
    parser.add_argument('--qr', action='store_true', help='Print a private URL QR (localhost for SSH forwarding, or --public-origin; requires qr extra)')
    parser.add_argument('--qr-file', help='Save/replace a private QR SVG at an absolute path outside HOME, instead of terminal QR')
    args = parser.parse_args()
    if args.enable_send and not args.state_dir:
        parser.error('--enable-send requires --state-dir on durable storage outside HOME')
    if any(not re.fullmatch(r'[a-f0-9-]{36}', s) for s in args.allow_session):
        parser.error('Invalid session UUID')
    try:
        serve(args.port, set(args.allow_session), args.discover, args.enable_send, args.state_dir, args.public_origin, args.qr, args.qr_file)
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
