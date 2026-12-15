"""Synthetic only: never calls a live Herdr process."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid

spec = importlib.util.spec_from_file_location('harken_server', Path(__file__).resolve().parents[1] / 'server.py')
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)


class JournalTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.source = self.root / 'transcript.jsonl'
        self.source.write_text('')
        self.directory = self.root / 'journal'
        self.journal = server.SubmissionJournal(self.directory)
        self.agent = dict(id='a' * 64, server='fixture', pane='p1', terminal='t1', session=str(uuid.uuid4()), status='idle')
        self.current = dict(agent='claude', pane_id='p1', terminal_id='t1', agent_session=dict(kind='id', value=self.agent['session'], source='fixture'), agent_status='idle')
        self.request = dict(request_id=str(uuid.uuid4()), thread=self.agent['id'], text='Synthetic prompt only')
        self.path_patch = patch.object(server, 'transcript', return_value=self.source)
        self.path_patch.start()
        self.run_patch = patch.object(server, 'run', side_effect=self.query)
        self.run = self.run_patch.start()
        self.fail = False
        self.dispatches = 0

    def query(self, *args):
        if 'prompt' in args:
            self.dispatches += 1
            self.assertEqual(args, ('--session', 'fixture', 'agent', 'prompt', 'p1', self.request['text']))
            if self.fail:
                raise server.subprocess.TimeoutExpired('mock', 1)
            return {}
        return {'agent': self.current}

    def tearDown(self):
        self.run_patch.stop()
        self.path_patch.stop()
        self.tmp.cleanup()

    def send(self, request=None):
        return self.journal.send(request or self.request, [self.agent])

    def test_explicit_reconciliation_audit_and_restart(self):
        self.send()
        candidate = str(uuid.uuid4())
        self.source.write_text(json.dumps(dict(type='user', uuid=candidate, sessionId=self.agent['session'], message={'content': 'Other terminal draft ' + self.request['text']})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')
        with self.journal.connect() as db:
            db.execute('INSERT INTO queues (thread,session_key,paused,reason,heartbeat) VALUES (?,?,0,?,0)', (self.agent['id'], self.agent['session'], 'Ready'))
        evidence = self.journal.reconciliation_evidence(self.agent['id'], [self.agent])
        payload = dict(thread=self.agent['id'], request_id=self.request['request_id'], evidence_token=evidence['evidence_token'], decision='received', candidate_uuid=candidate, reason='I reviewed the combined user text and confirm inclusion')
        with self.assertRaises(ValueError):
            self.journal.reconcile_submission(dict(payload, candidate_uuid=str(uuid.uuid4())), [self.agent])
        self.assertEqual(self.journal.reconcile_submission(payload, [self.agent])['state'], 'acknowledged')
        with self.assertRaises(ValueError):
            self.journal.reconcile_submission(payload, [self.agent])
        self.assertEqual(self.send()['state'], 'acknowledged')
        self.assertEqual(self.dispatches, 1)
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        # Background ticks never unpause; an explicit Resume releases the manual barrier.
        self.journal.queue_action(dict(action='tick', thread=self.agent['id']), [self.agent], internal=True)
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.journal.queue_action(dict(action='resume', thread=self.agent['id']), [self.agent])
        self.assertFalse(self.journal.queue_status(self.agent['id'])['paused'])
        with self.journal.connect() as db:
            self.assertEqual(db.execute('SELECT busy_seen FROM queues').fetchone()[0], 1)
        self.journal = server.SubmissionJournal(self.directory)
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'acknowledged')
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        with self.journal.connect() as db:
            audit = db.execute('SELECT * FROM reconciliation_audit').fetchone()
            self.assertEqual(audit['old_state'], 'submitted')
            self.assertEqual(audit['candidate_uuid'], candidate)
            self.assertEqual(audit['reason'], payload['reason'])
            self.assertEqual(audit['prompt_hash'], server.hashlib.sha256(self.request['text'].encode()).hexdigest())

    def test_reconciliation_stale_and_wrong_identity(self):
        self.send()
        evidence = self.journal.reconciliation_evidence(self.agent['id'], [self.agent])
        payload = dict(thread=self.agent['id'], request_id=self.request['request_id'], evidence_token=evidence['evidence_token'], decision='close-unresolved', reason='Receipt cannot be established; no resend')
        self.source.write_text('{}\n')
        with self.assertRaises(ValueError):
            self.journal.reconcile_submission(payload, [self.agent])
        with self.assertRaises(ValueError):
            self.journal.reconciliation_evidence(self.agent['id'], [dict(self.agent, session=str(uuid.uuid4()))])
        payload['evidence_token'] = self.journal.reconciliation_evidence(self.agent['id'], [self.agent])['evidence_token']
        self.assertEqual(self.journal.reconcile_submission(payload, [self.agent])['state'], 'closed-unresolved')
        self.assertEqual(self.dispatches, 1)

    def test_reconciliation_first_candidate_and_truncation(self):
        self.send()
        first, later = str(uuid.uuid4()), str(uuid.uuid4())
        self.source.write_text(''.join(json.dumps(dict(type='user', uuid=i, message={'content': text})) + '\n' for i, text in [(first, 'Interleaved text'), (later, self.request['text'])]))
        evidence = self.journal.reconciliation_evidence(self.agent['id'], [self.agent])
        self.assertEqual([c['uuid'] for c in evidence['candidates']], [first])
        payload = dict(thread=self.agent['id'], request_id=self.request['request_id'], evidence_token=evidence['evidence_token'], decision='received', candidate_uuid=later, reason='Cannot skip earlier user turn')
        with self.assertRaises(ValueError):
            self.journal.reconcile_submission(payload, [self.agent])
        replacement = self.root / 'replacement'
        replacement.write_text('')
        replacement.replace(self.source)
        with self.assertRaises(ValueError):
            self.journal.reconcile_submission(payload, [self.agent])
        self.assertEqual(self.dispatches, 1)

    def test_duplicate_ack_and_digest_conflict(self):
        self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.dispatches, 1)
        with self.assertRaises(ValueError):
            self.send(dict(self.request, text='Different'))

    def test_unknown_restart_and_pending_gate(self):
        self.fail = True
        self.assertEqual(self.send()['state'], 'unknown')
        self.journal = server.SubmissionJournal(self.directory)
        self.assertEqual(self.send()['state'], 'unknown')
        other = dict(self.request, request_id=str(uuid.uuid4()))
        self.assertEqual(self.send(other)['state'], 'rejected')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'unknown')
        self.assertEqual(self.dispatches, 1)

    def test_identity_busy_blocked(self):
        for state in ('running', 'blocked', 'unknown'):
            self.agent['status'] = state
            self.assertEqual(self.send(dict(self.request, request_id=str(uuid.uuid4())))['state'], 'rejected')
        self.agent['status'] = 'idle'
        self.current['terminal_id'] = 'replacement'
        self.assertEqual(self.send()['state'], 'rejected')
        self.assertEqual(self.dispatches, 0)

    def test_tui_trims_outer_whitespace(self):
        self.request['text'] = '  Synthetic prompt only \n'
        self.send()
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='trimmed', message={'content': 'Synthetic prompt only'})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'observed')

    def test_observation_plain_user_only(self):
        self.send()
        for extra in ({'isMeta': True}, {'isSidechain': True}):
            row = dict(type='user', uuid='ignored', message={'content': self.request['text']}, **extra)
            with self.source.open('a') as stream:
                stream.write(json.dumps(row) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='observed-id', message={'content': self.request['text']})) + '\n')
        result = self.journal.status(self.agent['id'])
        self.assertEqual(result['state'], 'observed')
        self.assertEqual(result['observed_uuid'], 'observed-id')

    def test_changed_inode_and_interleaving_fail_closed(self):
        self.send()
        replacement = self.root / 'new'
        replacement.write_text(json.dumps(dict(type='user', uuid='x', message={'content': self.request['text']})) + '\n')
        replacement.replace(self.source)
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')

    def test_session_pending_survives_new_pane_binding(self):
        self.fail = True
        self.send()
        replacement = dict(self.agent, id='b' * 64, pane='p2')
        request = dict(self.request, thread=replacement['id'], request_id=str(uuid.uuid4()))
        result = self.journal.send(request, [replacement])
        self.assertEqual(result['state'], 'rejected')
        self.assertEqual(self.journal.status(replacement['id'], replacement['session'])['state'], 'unknown')
        self.assertEqual(self.dispatches, 1)

    def test_information_command_envelope(self):
        self.request['text'] = '/cost'
        self.assertEqual(self.send()['state'], 'submitted')
        envelope = '<command-name>/cost</command-name>\n<command-message>cost</command-message>\n<command-args></command-args>'
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='command-observed', message={'content': envelope})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'observed')
        self.assertFalse(server.command_envelope(envelope.replace('/cost', '/clear'), '/cost'))
        self.assertFalse(server.command_envelope(envelope.replace('<command-args>', '<command-args>extra'), '/cost'))

    def test_clear_confirmation_and_old_transcript_only(self):
        for text, confirmation in [('/clear', False), ('/clear', 1), ('/clear ', True), ('/clear extra', True), ('/cost', True)]:
            with self.assertRaises(ValueError):
                self.send(dict(self.request, text=text, confirmed_clear=confirmation))
        self.request.update(text='/clear')
        self.fail = True
        self.assertEqual(self.send()['state'], 'unknown')
        self.assertEqual(self.send()['state'], 'unknown')
        self.assertEqual(self.dispatches, 1)
        envelope = '<command-name>/clear</command-name><command-message>clear</command-message><command-args></command-args>'
        self.assertTrue(server.command_envelope(envelope, '/clear'))
        self.assertTrue(server.command_envelope(envelope, '/clear', True))
        # New conversation UUID is not blocked or inferred successful by old unknown.
        new_agent = dict(self.agent, id='b' * 64, session=str(uuid.uuid4()))
        self.assertIsNone(self.journal.status(new_agent['id'], new_agent['session']))
        self.current['agent_session']['value'] = new_agent['session']
        other = dict(self.request, request_id=str(uuid.uuid4()), thread=new_agent['id'])
        self.assertEqual(self.journal.send(other, [new_agent])['state'], 'unknown')
        self.assertEqual(self.dispatches, 2)
        self.assertEqual(self.journal.status(self.agent['id'], self.agent['session'])['state'], 'unknown')
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='clear-envelope', message={'content': envelope})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'], self.agent['session'])['state'], 'observed')
        self.assertEqual(self.dispatches, 2)

    def test_compact_confirmation_receipt_and_no_retry(self):
        for fields in ({}, {'confirmed_compact': False}, {'confirmed_compact': 1},
                       {'confirmed_clear': True}, {'confirmed_compact': True, 'confirmed_clear': True}):
            with self.assertRaises(ValueError):
                self.send(dict(self.request, text='/compact', **fields))
        for text in ('/compact extra', '/compact ', ' /compact', '/compact\n', '/cost', '/clear', 'hello'):
            with self.assertRaises(ValueError):
                self.send(dict(self.request, text=text, confirmed_compact=True))
        self.assertEqual(self.dispatches, 0)
        self.request.update(text='/compact', confirmed_compact=True)
        self.assertEqual(self.send()['state'], 'submitted')
        self.journal = server.SubmissionJournal(self.directory)
        self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.dispatches, 1)
        envelope = '<command-name>/compact</command-name><command-message>compact</command-message><command-args></command-args>'
        self.assertFalse(server.command_envelope(envelope, '/compact'))
        self.assertFalse(server.command_envelope(envelope, '/compact', confirmed_clear=True))
        self.assertTrue(server.command_envelope(envelope, '/compact', confirmed_compact=True))
        self.assertFalse(server.command_envelope(envelope.replace('<command-args>', '<command-args>extra'), '/compact', confirmed_compact=True))
        self.assertFalse(server.command_envelope(envelope.replace('/compact', '/clear'), '/compact', confirmed_compact=True))
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='assistant', uuid='not-receipt', message={'content': '/compact'})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='compact-receipt', message={'content': envelope})) + '\n')
        result = self.journal.status(self.agent['id'])
        self.assertEqual(result['state'], 'observed')
        self.assertIn('not proof of completion', result['detail'])
        self.assertEqual(self.send()['state'], 'observed')
        self.assertEqual(self.dispatches, 1)

    def test_compact_plain_text_is_not_receipt(self):
        self.request.update(text='/compact', confirmed_compact=True)
        self.fail = True
        self.assertEqual(self.send()['state'], 'unknown')
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='plain', message={'content': '/compact'})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'unknown')
        self.assertEqual(self.send()['state'], 'unknown')
        self.assertEqual(self.dispatches, 1)

    def test_pasted_transport_receipt(self):
        self.request['text'] = 'First line\nSecond line'
        self.send()
        wrapper = '\n\n<pasted_content id="abc123">\n' + self.request['text'] + '\n</pasted_content id="abc123">\n'
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='pasted-receipt', message={'content': wrapper})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'observed')
        self.assertEqual(self.dispatches, 1)

    def test_rename_metadata_receipt(self):
        self.request['text'] = '/rename llm'
        self.send()
        notification = '<system-reminder>\nThe user named this session "llm". This may indicate the session\'s focus or intent.\n</system-reminder>'
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', isMeta=True, uuid='rename-meta', message={'content': notification})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'observed')
        self.assertEqual(self.dispatches, 1)

    def test_rename_name_validation_and_receipt(self):
        for text in ('/rename', '/rename ', '/rename  extra', '/rename extra ', '/rename a\nb', '/rename ' + 'a' * 121):
            with self.assertRaises(ValueError):
                self.send(dict(self.request, text=text))
        self.request['text'] = '/rename My project thread'
        self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.dispatches, 1)
        envelope = '<command-name>/rename</command-name><command-message>rename</command-message><command-args>My project thread</command-args>'
        self.assertFalse(server.command_envelope(envelope.replace('My project thread', 'Other'), self.request['text']))
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='rename-receipt', message={'content': envelope})) + '\n')
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'observed')

    def queue(self, action, **fields):
        return self.journal.queue_action(dict(action=action, thread=self.agent['id'], **fields), [self.agent])

    def test_queue_fifo_lifecycle_and_restart(self):
        first, second = str(uuid.uuid4()), str(uuid.uuid4())
        self.agent['status'] = 'working'
        self.queue('enqueue', item_id=first, text=self.request['text'])
        self.queue('enqueue', item_id=second, text='second')
        self.queue('edit', item_id=second, text='edited')
        self.queue('tick')
        self.assertEqual(self.dispatches, 0)
        self.agent['status'] = 'idle'
        self.queue('tick')
        self.assertEqual(self.dispatches, 1)
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='q-observed', message={'content':self.request['text']})) + '\n')
        self.queue('tick')  # receipt plus stale idle does not advance FIFO
        self.assertEqual(self.dispatches, 1)
        self.queue('remove', item_id=second)
        self.journal = server.SubmissionJournal(self.directory)
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.queue('tick')
        self.assertEqual(self.dispatches, 1)
        self.queue('resume')
        self.assertFalse(self.journal.queue_status(self.agent['id'])['paused'])

    def test_scheduler_background_fifo_receipt_and_lifecycle(self):
        first, second = str(uuid.uuid4()), str(uuid.uuid4())
        self.queue('enqueue', item_id=first, text=self.request['text'])
        self.queue('enqueue', item_id=second, text=self.request['text'])
        with self.journal.connect() as db:
            db.execute('UPDATE queues SET heartbeat=0')
        discover = unittest.mock.Mock(return_value=[self.agent])
        worker = server.QueueScheduler(self.journal, discover)
        worker.drain_once()
        self.assertEqual(self.dispatches, 1)
        worker.drain_once()  # no receipt
        self.assertEqual(self.dispatches, 1)
        with self.source.open('a') as stream:
            stream.write(json.dumps(dict(type='user', uuid='receipt-one', message={'content':self.request['text']})) + '\n')
        worker.drain_once()  # receipt without working must not advance
        self.assertEqual(self.dispatches, 1)
        self.agent['status'] = self.current['agent_status'] = 'working'
        worker.drain_once()
        self.agent['status'] = self.current['agent_status'] = 'idle'
        worker.drain_once()
        self.assertEqual(self.dispatches, 2)
        self.assertEqual(discover.call_count, 5)
        with self.journal.connect() as db:
            self.assertEqual([r[0] for r in db.execute('SELECT request_id FROM requests ORDER BY rowid')], [first, second])
            self.assertEqual(db.execute('SELECT heartbeat FROM queues').fetchone()[0], 0)

    def test_scheduler_disabled_heartbeat_and_config_validation(self):
        self.queue('enqueue', item_id=str(uuid.uuid4()), text=self.request['text'])
        for value in (0, 1, 'true', None, []):
            with self.assertRaises(ValueError):
                self.queue('configure', background=value)
        self.queue('configure', background=False)
        with self.journal.connect() as db:
            db.execute('UPDATE queues SET heartbeat=0')
        worker = server.QueueScheduler(self.journal, lambda: [self.agent])
        worker.drain_once()
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.queue('configure', background=True)
        worker.drain_once()
        self.assertEqual(self.dispatches, 0)  # configure never resumes
        self.queue('resume')
        self.assertEqual(self.dispatches, 0)
        worker.drain_once()
        self.assertEqual(self.dispatches, 1)

    def test_scheduler_restart_and_identity_approval_unknown(self):
        self.queue('enqueue', item_id=str(uuid.uuid4()), text=self.request['text'])
        self.journal = server.SubmissionJournal(self.directory)
        discover = unittest.mock.Mock(return_value=[self.agent])
        worker = server.QueueScheduler(self.journal, discover)
        worker.drain_once()
        discover.assert_not_called()
        self.queue('resume')
        self.agent['status'] = 'blocked'
        worker.drain_once()
        self.agent['status'] = 'idle'
        worker.drain_once()
        self.assertEqual(self.dispatches, 0)
        self.queue('resume')
        worker.discover_agents = lambda: [dict(self.agent, session=str(uuid.uuid4()))]
        worker.drain_once()
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.queue('resume')
        worker.discover_agents = lambda: [self.agent]
        self.fail = True
        worker.drain_once()
        self.queue('resume')
        worker.drain_once()
        self.assertEqual(self.dispatches, 1)
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])

    def test_scheduler_and_client_cross_journal_claim_once(self):
        self.queue('enqueue', item_id=str(uuid.uuid4()), text=self.request['text'])
        peer = server.SubmissionJournal(self.directory)
        self.queue('resume')
        barrier = server.threading.Barrier(2)
        errors = []
        def tick(journal, internal):
            try:
                barrier.wait(timeout=2)
                journal.queue_action(dict(action='tick', thread=self.agent['id']), [self.agent], internal=internal)
            except Exception as error:
                errors.append(error)
        workers = [server.threading.Thread(target=tick, args=(self.journal, True)),
                   server.threading.Thread(target=tick, args=(peer, False))]
        for worker in workers:
            worker.start()
        for worker in workers:
            worker.join(5)
            self.assertFalse(worker.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual(self.dispatches, 1)

    def test_scheduler_all_resumed_queues_and_thread_stop(self):
        self.queue('enqueue', item_id=str(uuid.uuid4()), text=self.request['text'])
        other = dict(self.agent, id='b' * 64, session=str(uuid.uuid4()))
        self.journal.queue_action(dict(action='enqueue', thread=other['id'], item_id=str(uuid.uuid4()), text='other'), [other])
        discover = unittest.mock.Mock(return_value=[self.agent, other])
        worker = server.QueueScheduler(self.journal, discover, interval=0.01)
        with patch.object(self.journal, 'queue_action', wraps=self.journal.queue_action) as tick:
            worker.drain_once()
            self.assertEqual(tick.call_count, 2)
        discover.assert_called_once()
        # Start and stop a real synthetic worker without a server or commands.
        event = server.threading.Event()
        with patch.object(worker, 'drain_once', side_effect=event.set):
            worker.start()
            try:
                self.assertTrue(event.wait(2))
            finally:
                worker.stop()
        self.assertFalse(worker.worker.is_alive())

    def test_queue_rejects_commands_bounds_and_conflict(self):
        for text in ('/cost', ' /clear', '<command>', 'a' * 32769):
            with self.assertRaises(ValueError):
                self.queue('enqueue', item_id=str(uuid.uuid4()), text=text)
        rid = str(uuid.uuid4())
        self.queue('enqueue', item_id=rid, text='first')
        self.queue('enqueue', item_id=rid, text='first')
        with self.assertRaises(ValueError):
            self.queue('enqueue', item_id=rid, text='other')
        for i in range(19):
            self.queue('enqueue', item_id=str(uuid.uuid4()), text=str(i))
        with self.assertRaises(ValueError):
            self.queue('enqueue', item_id=str(uuid.uuid4()), text='full')
        self.assertEqual(self.dispatches, 0)

    def test_queue_claim_crash_unknown_identity_disconnect(self):
        rid = str(uuid.uuid4())
        self.queue('enqueue', item_id=rid, text=self.request['text'])
        with self.journal.connect() as db:
            db.execute("UPDATE queue_items SET state='claimed' WHERE id=?", (rid,))
        self.journal = server.SubmissionJournal(self.directory)
        self.queue('resume'); self.queue('tick')
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.assertEqual(self.dispatches, 0)
        self.queue('configure', background=False)
        with self.journal.connect() as db:
            db.execute("UPDATE queue_items SET state='queued' WHERE id=?", (rid,))
            db.execute('UPDATE queues SET heartbeat=0, paused=0')
        self.queue('tick')
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.agent['session'] = str(uuid.uuid4())
        self.queue('resume'); self.queue('sendnext')
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])
        self.assertEqual(self.dispatches, 0)

    def test_queue_unknown_dispatch_never_replayed(self):
        self.fail = True
        self.queue('enqueue', item_id=str(uuid.uuid4()), text=self.request['text'])
        self.queue('tick')
        self.assertEqual(self.dispatches, 1)
        self.journal = server.SubmissionJournal(self.directory)
        self.queue('resume'); self.queue('tick'); self.queue('sendnext')
        self.assertEqual(self.dispatches, 1)
        self.assertTrue(self.journal.queue_status(self.agent['id'])['paused'])

    def test_unconfirmed_receipt_auto_discard_no_replay(self):
        self.send()
        now = server.time.time()
        with self.journal.connect() as db:
            db.execute('UPDATE requests SET created_at=? WHERE request_id=?', (now, self.request['request_id']))
        with patch.object(server.time, 'time', return_value=now + 29):
            self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')
        with patch.object(server.time, 'time', return_value=now + 31):
            self.assertEqual(self.journal.status(self.agent['id'])['state'], 'discarded')
        self.assertEqual(self.send()['state'], 'discarded')
        self.assertEqual(self.dispatches, 1)

    def test_model_selection_dedicated_catalog_and_no_retry(self):
        model = 'fixture-model[1m]'
        self.request['text'] = '/model ' + model
        payload = dict(request_id=self.request['request_id'], thread=self.agent['id'], model=model)
        with self.assertRaises(ValueError):
            self.send()
        with patch.object(server, 'model_catalog', return_value={'options': [{'model': model}]}):
            first = self.journal.select_model(payload, [self.agent])
            second = self.journal.select_model(payload, [self.agent])
            self.assertEqual(first['requested_model'], model)
            self.assertEqual(first['model_change_state'], 'unverified')
            self.assertEqual(first, second)
            self.assertEqual(self.dispatches, 1)
            self.source.write_text(json.dumps({'type': 'user', 'uuid': str(uuid.uuid4()), 'message': {'content': '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>' + model + '</command-args>'}}) + '\n')
            observed = self.journal.status(self.agent['id'])
            self.assertEqual(observed['state'], 'observed')
            self.assertEqual(observed['model_change_state'], 'unverified')
            for bad in ('unknown', 'fixture\n/model other', '/model other'):
                with self.assertRaises(ValueError):
                    self.journal.select_model(dict(payload, model=bad), [self.agent])
        self.assertEqual(self.dispatches, 1)

    def test_model_selection_busy_and_identity_guard(self):
        self.request['text'] = '/model fixture'
        payload = dict(request_id=self.request['request_id'], thread=self.agent['id'], model='fixture')
        with patch.object(server, 'model_catalog', return_value={'options': [{'model': 'fixture'}]}):
            self.current['agent_session']['value'] = str(uuid.uuid4())
            result = self.journal.select_model(payload, [self.agent])
        self.assertEqual(result['state'], 'rejected')
        self.assertEqual(self.dispatches, 0)

    def test_model_catalog_precedence_and_no_secret_leak(self):
        home = self.root / 'home'
        project = self.root / 'project'
        for directory in (home / '.claude', project / '.claude'):
            directory.mkdir(parents=True)
        (home / '.claude/settings.json').write_text(json.dumps({'env': {'API_KEY': 'do-not-expose'}, 'modelPicker': {'replaceBuiltInOptions': True, 'options': [{'model': 'fixture-a', 'label': 'Fixture A'}]}}))
        with patch.object(server.Path, 'home', return_value=home):
            result = server.model_catalog({'project': str(project)})
            self.assertEqual(result['options'][0]['model'], 'fixture-a')
            self.assertNotIn('do-not-expose', json.dumps(result))
            (project / '.claude/settings.local.json').write_text(json.dumps({'modelPicker': {'options': [{'model': 'fixture-b'}]}}))
            self.assertEqual(server.model_catalog({'project': str(project)})['options'][0]['model'], 'fixture-b')
            (project / '.claude/settings.local.json').write_text('{broken')
            self.assertEqual(server.model_catalog({'project': str(project)})['options'], [])

    def test_first_prompt_without_transcript(self):
        with patch.object(server, 'transcript', side_effect=ValueError('No transcript')), patch.object(server.Path, 'glob', return_value=iter([])):
            self.assertEqual(self.send()['state'], 'submitted')
            self.assertEqual(self.send()['state'], 'submitted')
        self.assertEqual(self.dispatches, 1)
        self.assertEqual(self.journal.status(self.agent['id'])['state'], 'submitted')

    def test_forbidden_input_and_private_state(self):
        self.assertEqual(self.directory.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.journal.path.stat().st_mode & 0o777, 0o600)
        for text in ('/clear extra', '\x1b[A', 'a' * 32769, ''):
            with self.assertRaises(ValueError):
                self.send(dict(self.request, text=text))
        self.assertEqual(self.dispatches, 0)


if __name__ == '__main__':
    unittest.main()
