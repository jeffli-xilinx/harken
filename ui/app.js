'use strict';
const $ = id => document.getElementById(id) || ({'outgoing-message': outgoingNode, 'outgoing-text': outgoingTextNode, 'delivery-status': deliveryNode})[id];
const desktop = Boolean(window.__TAURI__?.core?.invoke);
const invoke = (command, args) => window.__TAURI__.core.invoke(command, args);
let desktopConnected = false;
let connectionGeneration = 0;
let token = desktop ? '' : new URLSearchParams(location.hash.slice(1)).get('token') || '';
// Keep authentication only for this tab's lifetime, including page refreshes.
try {
  if (token) sessionStorage.setItem('harken.token', token);
  else if (!desktop) token = sessionStorage.getItem('harken.token') || '';
} catch {}
history.replaceState(null, '', location.pathname);
let threads = [], selected = null, previous = '', busy = false;
try { selected = localStorage.getItem('harken.selectedThread') || null; } catch {}
function renderMarkdown(source) {
  const renderer = new marked.Renderer();
  renderer.html = ({text}) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  renderer.image = ({text}) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const fragment = DOMPurify.sanitize(marked.parse(source, {renderer, gfm: true, breaks: false}), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr'],
    ALLOWED_ATTR: ['href', 'title', 'start', 'class'],
  });
  for (const link of fragment.querySelectorAll('a')) {
    const href = link.getAttribute('href') || '';
    if (desktop || !/^https?:\/\//i.test(href)) link.removeAttribute('href');
    else { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
  }
  for (const pre of fragment.querySelectorAll('pre')) {
    const wrapper = document.createElement('div'); wrapper.className = 'code-block';
    const bar = document.createElement('div'); bar.className = 'code-bar';
    const language = document.createElement('span');
    language.textContent = pre.querySelector('code')?.className.replace(/^language-/, '') || 'text';
    const copy = document.createElement('button'); copy.textContent = 'Copy';
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(pre.textContent); copy.textContent = 'Copied'; }
      catch { copy.textContent = 'Copy unavailable'; }
      setTimeout(() => { copy.textContent = 'Copy'; }, 1800);
    };
    bar.append(language, copy); pre.replaceWith(wrapper); wrapper.append(bar, pre);
  }
  for (const table of fragment.querySelectorAll('table')) {
    const wrapper = document.createElement('div'); wrapper.className = 'table-scroll';
    table.replaceWith(wrapper); wrapper.append(table);
  }
  return fragment;
}
async function api(path) {
  if (desktop) {
    const generation = connectionGeneration;
    const value = await invoke('get_json', {path});
    if (generation !== connectionGeneration) throw new Error('Connection changed.');
    return value;
  }
  const response = await fetch(path, {headers: {Authorization: 'Bearer ' + token}, cache: 'no-store'});
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Connection unavailable');
  return value;
}
let followConversation = true;
$('messages').addEventListener('scroll', () => {
  const view = $('messages');
  followConversation = view.scrollHeight - view.scrollTop - view.clientHeight < 100;
});
const outgoingNode = $('outgoing-message');
const outgoingTextNode = $('outgoing-text');
const deliveryNode = $('delivery-status');
const activityNode = document.createElement('div');
activityNode.id = 'agent-activity'; activityNode.setAttribute('role', 'status');
const activityTimes = new Map();
const latestActivities = new Map();
const activityChecks = new Map();
function updateActivity() {
  const thread = threads.find(t => t.id === selected);
  const record = submissions.get(selected);
  const working = thread && ['working', 'running'].includes(thread.status);
  const waiting = record && ['submitted', 'unknown'].includes(record.state);
  const blocked = thread?.status === 'blocked';
  const active = Boolean(thread && (working || waiting || sending || blocked));
  activityNode.hidden = !active;
  if (!active) { activityTimes.delete(selected); activityChecks.delete(selected); return; }
  if (!activityTimes.has(selected)) activityTimes.set(selected, Date.now());
  const seconds = Math.floor((Date.now() - activityTimes.get(selected)) / 1000);
  const label = sending ? 'Sending message' : blocked ? 'Waiting for input in the terminal' : working ? 'Agent working' : waiting ? 'Delivery unconfirmed - check terminal; no automatic resend' : 'Waiting for session response';
  const activity = latestActivities.get(selected);
  const age = activity ? Math.max(0, Math.floor((Date.now() - activity.changedAt) / 1000)) : seconds;
  const check = Math.floor(seconds / 30);
  let update = '';
  if (check > 0) {
    const snapshot = activityChecks.get(selected);
    if (!snapshot || snapshot.check !== check) activityChecks.set(selected, {check, text: activity?.text || 'No new recorded activity', age, connected: statusReady.has(selected)});
    const state = activityChecks.get(selected);
    update = ' / ' + (state.connected ? 'Update at ' + (check * 30) + 's: ' : 'Connection not verified: ') + state.text + ' (last change ' + state.age + 's ago)';
  } else if (activity) update = ' / ' + activity.text;
  activityNode.textContent = label + ' / ' + seconds + 's' + update;
  activityNode.dataset.busy = String(!blocked);
  if (activityNode.parentElement !== $('messages')) $('messages').append(activityNode);
}
setInterval(updateActivity, 1000);
let sendEnabled = false, sending = false;
const drafts = new Map(), submissions = new Map(), statusReady = new Set();
const scope = () => desktop ? $('ssh-target').value.trim() : location.host;
const storageKey = (kind, id) => 'harken.' + kind + '.' + scope() + '.' + id;
function saved(kind, id, fallback = null) {
  try { return JSON.parse(sessionStorage.getItem(storageKey(kind, id))) ?? fallback; } catch { return fallback; }
}
function save(kind, id, value) {
  try { sessionStorage.setItem(storageKey(kind, id), JSON.stringify(value)); } catch {}
}
let queueEnabled = false, queueBusy = false;
const queues = new Map();
let queueEditing = null;
const queuePanel = document.createElement('section'); queuePanel.id = 'prompt-queue'; queuePanel.hidden = true;
$('prompt').parentElement.before(queuePanel);
async function queueAction(action, extra = {}) {
  const id = selected, generation = connectionGeneration;
  if (!id || queueBusy || !statusReady.has(id)) return;
  queueBusy = true;
  if (action === 'enqueue') save('enqueueUnknown', id, extra);
  try {
    const payload = {action, thread:id, ...extra};
    let data;
    if (desktop) data = await invoke('queue_action', {payload});
    else {
      const response = await fetch('/api/queue', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(20000)});
      data = await response.json(); if (!response.ok) throw new Error(data.error);
    }
    if (generation !== connectionGeneration) return;
    queues.set(id, data.queue);
    if (action === 'enqueue') {
      if (voiceSendTracking?.thread === id && voiceSendTracking.requestId === null) {
        voiceResult('Prompt queued. It will be sent when the session is ready.');
        voiceSendTracking = null;
        voiceFeedbackTimer = setTimeout(() => { voiceFeedback.hidden = true; }, 3500);
      }
      save('enqueueUnknown', id, null);
      if ((drafts.get(id) ?? saved('draft', id, '')) === extra.text) {
        drafts.set(id, ''); save('draft', id, ''); if (selected === id) $('prompt').value = '';
      }
    }
  } catch {
    // Enqueue ambiguity is durable in this tab: inspect GET status, never retry blindly.
    if (action === 'enqueue') save('enqueueUnknown', id, extra);
    $('notice').textContent = 'Queue action unconfirmed. Draft preserved; inspect queue before doing anything again.';
  } finally { queueBusy = false; renderQueue(); composer(); }
}
function renderQueue() {
  if (queueEditing?.thread === selected) return;
  queueEditing = null;
  const q = queues.get(selected); queuePanel.replaceChildren();
  queuePanel.hidden = !queueEnabled || !q || (!q.items?.length && !saved('enqueueUnknown', selected));
  if (queuePanel.hidden) return;
  if (saved('enqueueUnknown', selected)) { const warning = document.createElement('p'); warning.textContent = 'Enqueue unconfirmed. Draft preserved. Do not enqueue again; inspect status.'; queuePanel.append(warning); }
  const backgroundLabel = document.createElement('label');
  const background = document.createElement('input'); background.type = 'checkbox';
  background.checked = q.continue_when_disconnected === 1 || q.continue_when_disconnected === true;
  background.disabled = queueBusy;
  background.onchange = () => queueAction('configure', {background:background.checked});
  backgroundLabel.append(background, 'Continue when disconnected'); queuePanel.append(backgroundLabel);
  const heading = document.createElement('div'); heading.textContent = 'Prompt queue / ' + (q.paused ? 'Paused: ' + q.reason : 'FIFO / ' + (q.reason || 'Ready')); queuePanel.append(heading);
  for (const [label, action] of [[q.paused ? 'Resume' : 'Pause', q.paused ? 'resume' : 'pause'], ['Send next', 'sendnext']]) {
    const button = document.createElement('button'); button.textContent = label; button.type = 'button';
    button.disabled = queueBusy || (action === 'sendnext' && (q.paused || !['idle','done'].includes(threads.find(t => t.id === selected)?.status)));
    button.onclick = () => queueAction(action); queuePanel.append(button);
  }
  for (const item of q.items || []) {
    if (['submitted','observed','removed'].includes(item.state)) continue;
    const card = document.createElement('div'); card.className = 'queued-card';
    const text = document.createElement('div'); text.textContent = item.text; card.append(text);
    const state = document.createElement('small'); state.textContent = item.state; card.append(state);
    if (item.state === 'queued') {
      const edit = document.createElement('button'); edit.textContent = 'Edit'; edit.type = 'button';
      edit.onclick = () => {
        queueEditing = {thread:selected, item:item.id};
        const input = document.createElement('textarea'); input.value = item.text; input.setAttribute('aria-label', 'Edit queued prompt');
        const saveButton = document.createElement('button'); saveButton.textContent = 'Save'; saveButton.onclick = async () => { await queueAction('edit', {item_id:item.id, text:input.value}); queueEditing = null; renderQueue(); };
        const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.onclick = () => { queueEditing = null; renderQueue(); };
        card.replaceChildren(input, saveButton, cancel); input.focus();
      };
      const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.type = 'button'; remove.onclick = () => queueAction('remove', {item_id:item.id});
      card.append(edit, remove);
    }
    queuePanel.append(card);
  }
}
function shouldQueue() {
  const thread = threads.find(t => t.id === selected);
  return queueEnabled && (['working','running'].includes(thread?.status) || queues.get(selected)?.items?.some(i => i.state === 'queued'));
}
let clearApproval = null;
const clearPanel = document.createElement('div');
clearPanel.id = 'clear-confirmation'; clearPanel.hidden = true;
clearPanel.setAttribute('role', 'group'); clearPanel.setAttribute('aria-label', 'Confirm clear context');
const clearLabel = document.createElement('p');
clearLabel.textContent = 'Clear agent context? Harken will not delete saved transcripts or history. The session identity may change; explicitly reselect the discovered session afterward. Delivery may remain unknown. Never resend automatically.';
const clearConfirm = document.createElement('button'); clearConfirm.type = 'button'; clearConfirm.textContent = 'Confirm /clear';
const clearCancel = document.createElement('button'); clearCancel.type = 'button'; clearCancel.textContent = 'Cancel';
clearPanel.append(clearLabel, clearConfirm, clearCancel);
$('prompt').parentElement.append(clearPanel);
function cancelClear() { clearApproval = null; clearPanel.hidden = true; }
clearCancel.onclick = cancelClear;
// Enter in the composer only opens this panel; it never approves it.
clearPanel.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
  if (event.key === 'Escape') cancelClear();
});
clearConfirm.onclick = () => submitPrompt(true);
function composer() {
  if (clearApproval && (clearApproval.id !== selected || clearApproval.text !== $('prompt').value || clearApproval.generation !== connectionGeneration)) cancelClear();
  const thread = threads.find(t => t.id === selected);
  const record = submissions.get(selected) || saved('submission', selected);
  const pending = record && ['unknown', 'submitted'].includes(record.state);
  const available = sendEnabled && thread && (['idle', 'done'].includes(thread.status) || shouldQueue()) && (!pending || (record.state === 'submitted' && shouldQueue())) && !saved('enqueueUnknown', selected) && !queueBusy && !sending && statusReady.has(selected) && (!desktop || desktopConnected);
  // Drafting is local and must not depend on agent readiness or send consent.
  $('prompt').disabled = !thread;
  $('prompt').placeholder = thread ? 'Write a message...' : 'Select a thread to write a message...';
  $('send-button').disabled = !available || !$('prompt').value.trim();
  $('send-warning').textContent = sendEnabled ? 'Coordinated LIVE mode: NOT fully safe. Herdr has no atomic expected-identity or empty-draft check. Commands: /cost, /context; /clear clears context; /compact compresses context and may take time. Both require separate confirmation, neither deletes saved history. No terminal approvals or automatic resend.' : 'Sending and model changes are disabled. No new agent or copied conversation.';
  const reason = !thread ? 'Select a thread.'
    : !sendEnabled ? 'Restart the companion with --enable-send and open its new token URL.'
    : desktop && !desktopConnected ? 'Reconnect to the companion.'
    : sending ? 'Submitting your message... Do not resend.'
    : shouldQueue() ? 'Queue an ordinary prompt for a future idle turn. Paused queues require explicit Resume.'
    : pending ? (record.state === 'submitted' ? 'Sent to Herdr. Waiting for the message to appear in the session transcript...' : 'Delivery uncertain. Your draft is preserved. Inspect the original terminal; do not resend.')
    : !['idle', 'done'].includes(thread.status) ? 'Waiting for the session to become idle (currently ' + thread.status + ').'
    : !statusReady.has(selected) ? 'Waiting for submission-status verification. Check the connection notice above.'
    : !$('prompt').value.trim() ? 'Type a message.' : 'Ready to send.';
  $('send-button').title = reason;
  $('send-button').textContent = sending ? 'Sending...' : shouldQueue() ? 'Queue' : pending ? 'Pending' : 'Send';
  renderQueue();
  $('delivery-status').dataset.state = sending ? 'sending' : pending ? record.state : !available && $('prompt').value.trim() ? 'blocked' : 'ready';
  const outgoing = $('outgoing-message');
  outgoing.hidden = !(record && ['unknown', 'submitted', 'rejected'].includes(record.state));
  $('outgoing-text').textContent = outgoing.hidden ? '' : record.text || '';
  $('delivery-status').textContent = record?.state === 'submitted' ? 'Sending... Waiting for session confirmation.'
    : record?.state === 'unknown' ? (sending ? 'Sending...' : 'Delivery not confirmed. Do not resend; check the terminal.')
    : record?.state === 'rejected' ? 'Not sent: ' + record.detail : '';
  $('send-button').setAttribute('aria-label', available ? 'Send' : reason);
  // The transient message lives in the timeline and survives conversation redraws.
  if (outgoing.parentElement !== $('messages')) $('messages').append(outgoing);
  updateActivity();
  if (followConversation) requestAnimationFrame(() => { if (followConversation) $('messages').scrollTop = $('messages').scrollHeight; });
}
function explainBlockedSend() {
  composer();
  const status = $('delivery-status');
  $('outgoing-message').hidden = false;
  $('outgoing-text').textContent = '';
  status.textContent = 'Not sent: ' + $('send-button').title;
  status.classList.remove('attention');
  void status.offsetWidth;
  status.classList.add('attention');
  status.scrollIntoView({block:'nearest'});
}
function restoreDraft() {
  $('prompt').value = drafts.get(selected) ?? saved('draft', selected, '');
  composer();
}
$('prompt').addEventListener('input', () => {
  cancelClear();
  if (selected) { drafts.set(selected, $('prompt').value); save('draft', selected, $('prompt').value); }
  composer();
});
$('send-button').onclick = () => submitPrompt(false);
function validRename(text) {
  if (!text.startsWith('/rename ')) return false;
  const name = text.slice(8);
  return Boolean(name && name === name.trim() && new TextEncoder().encode(name).length <= 120 && !/[\x00-\x1f\x7f-\x9f]/.test(name));
}
async function submitPrompt(confirmedAction = false) {
  if ($('send-button').disabled) { cancelClear(); return; }
  const id = selected, generation = connectionGeneration, text = $('prompt').value;
  if (shouldQueue()) {
    if (text.trimStart().startsWith('/') || text.trimStart().startsWith('<') || new TextEncoder().encode(text).length > 32768 || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) {
      $('notice').textContent = 'Queue accepts ordinary text only, at most 32 KiB. Commands cannot be queued.'; return;
    }
    await queueAction('enqueue', {item_id:crypto.randomUUID(), text}); return;
  }
  if (['/clear', '/compact'].includes(text)) {
    if (!confirmedAction) {
      clearPanel.id = text === '/compact' ? 'compact-confirmation' : 'clear-confirmation';
      clearPanel.setAttribute('aria-label', 'Confirm ' + text + ' context');
      clearLabel.textContent = text === '/compact'
        ? 'Compress agent context? This does not delete saved transcripts or history. Compaction may take time. Observed receipt is not proof that compaction completed. Delivery may remain unknown. Never resend automatically.'
        : 'Clear agent context? Harken will not delete saved transcripts or history. The session identity may change; explicitly reselect the discovered session afterward. Delivery may remain unknown. Never resend automatically.';
      clearConfirm.textContent = 'Confirm ' + text;
      clearApproval = {id, generation, text}; clearPanel.hidden = false; return;
    }
    if (!clearApproval || clearApproval.id !== id || clearApproval.generation !== generation || clearApproval.text !== text) { cancelClear(); return; }
  } else if (confirmedAction) { cancelClear(); return; }
  cancelClear();
  if (new TextEncoder().encode(text).length > 32768 || (text.trimStart().startsWith('<') || (text.trimStart().startsWith('/') && !['/cost', '/context', '/clear', '/compact'].includes(text) && !validRename(text))) || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) {
    $('delivery-status').textContent = 'Not sent: use plain text up to 32 KiB, or exactly /cost, /context, or separately confirmed /clear or /compact. Also supported: /rename followed by a single-line name up to 120 bytes. Other commands and control characters are blocked.'; return;
  }
  const request = {thread: id, request_id: crypto.randomUUID(), text};
  if (voiceSendTracking?.thread === id && voiceSendTracking.requestId === null) voiceSendTracking.requestId = request.request_id;
  if (confirmedAction) request[text === '/compact' ? 'confirmed_compact' : 'confirmed_clear'] = true;
  const intent = {state:'unknown', text, startedAt:Date.now(), request_id:request.request_id, detail:'Sending; outcome not yet known. Do not resend.'};
  submissions.set(id, intent); save('submission', id, intent);
  drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
  followConversation = true;
  sending = true; composer();
  $('messages').scrollTop = $('messages').scrollHeight;
  try {
    let data;
    if (desktop) data = await invoke('send_prompt', {thread:id, requestId:request.request_id, text, ...(confirmedAction ? (text === '/compact' ? {confirmedCompact:true} : {confirmedClear:true}) : {})});
    else {
      const response = await fetch('/api/send', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(request), signal:AbortSignal.timeout(20000)});
      data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Delivery unknown');
    }
    if (generation !== connectionGeneration) return;
    const record = {...data.submission, text, startedAt:intent.startedAt};
    submissions.set(id, record); save('submission', id, record);
    voiceDelivery(id, record);
  } catch {
    // Never replay a POST, even after connection recovery or a refresh.
  } finally {
    sending = false;
    if (generation === connectionGeneration && selected === id) composer();
  }
};
let cliFilter = 'all';
let inspectedProvider = null;
const providerNames = {claude: 'Claude Code', codex: 'Codex'};
// Adapted from T3 Code ProviderModelPicker.logic.ts at e305ce7; see THIRD_PARTY_NOTICES.
// Retain the actual session model even when its provider cannot be changed.
function retainedModelWhileProviderLocked(entry, model) {
  if (!entry || (entry.enabled && entry.isAvailable) || !model) return undefined;
  if (entry.driverKind === 'opencode' || entry.driverKind === 'antigravity') return undefined;
  return entry.models.find(candidate => candidate.slug === model) ?? {slug: model, name: model};
}
function updatePicker(thread = threads.find(t => t.id === selected)) {
  const active = thread?.cli;
  const provider = inspectedProvider || active || 'claude';
  const retained = retainedModelWhileProviderLocked(active ? {
    driverKind: active, enabled: false, isAvailable: true, models: [],
  } : null, thread?.model);
  $('model-label').textContent = thread ? (retained?.name || 'Model not exposed') : 'Select a thread';
  $('model-trigger').title = thread ? (providerNames[active] || 'Unknown CLI') + ' / attached session' : 'Inspect providers and models';
  const query = $('model-search').value.trim().toLowerCase();
  const rail = $('provider-rail');
  const focusedProvider = rail.contains(document.activeElement) ? document.activeElement.dataset.provider : null;
  rail.replaceChildren();
  for (const [key, name] of Object.entries(providerNames)) {
    const button = document.createElement('button'); button.type = 'button';
    button.dataset.provider = key;
    button.className = 'provider-option' + (provider === key ? ' current' : '');
    button.setAttribute('aria-pressed', String(provider === key));
    const label = document.createElement('span'); label.textContent = name;
    const detail = document.createElement('small');
    detail.textContent = key === active ? 'Attached / locked' : key === 'codex' ? 'Adapter pending' : 'Not attached';
    button.append(label, detail);
    button.onclick = () => { inspectedProvider = key; updatePicker(); };
    rail.append(button);
  }
  if (focusedProvider) rail.querySelector('[data-provider="' + focusedProvider + '"]')?.focus({preventScroll: true});
  const results = $('model-results'); results.replaceChildren();
  const modelLabel = provider === active ? retained?.name || 'Unknown / not exposed' : 'No session model';
  const searchable = [providerNames[provider], modelLabel, provider === 'codex' ? 'adapter pending' : ''].join(' ').toLowerCase();
  const row = document.createElement('div'); row.className = 'model-option';
  const label = document.createElement('strong');
  label.textContent = query && !searchable.includes(query) ? 'No matching models' : modelLabel;
  const detail = document.createElement('small');
  detail.textContent = query && !searchable.includes(query) ? 'Try a provider name or the session model.'
    : provider === 'codex' && active !== 'codex' ? 'Codex adapter is not implemented. No model catalog is connected.'
    : provider !== active ? 'Select a thread attached to this provider to inspect its model.'
    : retained ? 'Reported by the attached session. Switching is unavailable.' : 'This adapter does not expose a verified model. No model is assumed.';
  row.append(label, detail); results.append(row);
  $('picker-status').textContent = thread
    ? 'Provider locked to this running session. ' + (thread.model_notice || 'Model switching is not supported by this adapter.')
    : 'Select an existing thread. Providers cannot be changed in this read-only preview.';
}
function closePicker(restoreFocus = false) {
  $('model-popup').hidden = true; $('model-trigger').setAttribute('aria-expanded', 'false');
  if (restoreFocus) $('model-trigger').focus();
}
$('model-trigger').onclick = () => {
  if (!$('model-popup').hidden) { closePicker(true); return; }
  inspectedProvider = null; $('model-search').value = ''; updatePicker();
  $('model-popup').hidden = false; $('model-trigger').setAttribute('aria-expanded', 'true');
  $('model-search').focus();
};
$('model-search').addEventListener('input', () => {
  const query = $('model-search').value.trim().toLowerCase();
  const match = Object.keys(providerNames).find(key => providerNames[key].toLowerCase().includes(query));
  if (query && match) inspectedProvider = match;
  updatePicker();
});
$('picker-close').onclick = () => closePicker(true);
document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.picker-anchor')) closePicker();
});
const copySetting = document.createElement('label'); copySetting.className = 'copy-selection-setting';
const copyCheckbox = document.createElement('input'); copyCheckbox.type = 'checkbox'; copyCheckbox.id = 'copy-selection';
copySetting.append(copyCheckbox, document.createTextNode('Copy on select'));
document.querySelector('.view-settings').append(copySetting);
try { copyCheckbox.checked = localStorage.getItem('harken.copySelection') === 'true'; } catch {}
copyCheckbox.onchange = () => { try { localStorage.setItem('harken.copySelection', String(copyCheckbox.checked)); } catch {} };
const copyStatus = document.createElement('span'); copyStatus.id = 'copy-status'; copyStatus.setAttribute('role', 'status'); copySetting.after(copyStatus);
let copyStatusTimer;
function showCopyStatus(text) { copyStatus.textContent = text; clearTimeout(copyStatusTimer); copyStatusTimer = setTimeout(() => { copyStatus.textContent = ''; }, 2500); }
async function copySelectedConversation() {
  if (!copyCheckbox.checked) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0), view = $('messages');
  if (!view.contains(range.startContainer) || !view.contains(range.endContainer)) return;
  const text = selection.toString(); if (!text) return;
  const ranges = Array.from({length:selection.rangeCount}, (_, i) => selection.getRangeAt(i).cloneRange());
  const fallback = () => {
    const area = document.createElement('textarea'); area.value = text;
    area.style.cssText = 'position:fixed;left:-9999px;top:0;'; document.body.append(area);
    const focused = document.activeElement;
    try { area.select(); return document.execCommand('copy'); }
    finally {
      area.remove(); focused?.focus({preventScroll:true});
      selection.removeAllRanges(); for (const savedRange of ranges) selection.addRange(savedRange);
    }
  };
  try {
    // Use the synchronous gesture path first. An awaited permission rejection
    // or a timer can lose activation before execCommand gets its chance.
    if (!fallback()) {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
    }
    showCopyStatus('Copied');
  } catch { showCopyStatus('Copy blocked; press Ctrl/Cmd+C'); }
}
// Listen on document so releasing a drag outside the conversation still copies.
document.addEventListener('mouseup', copySelectedConversation);
document.addEventListener('touchend', copySelectedConversation);
document.addEventListener('keyup', event => { if (event.key === 'Shift' || event.shiftKey) copySelectedConversation(); });
const fontFamilies = {system: 'system-ui, sans-serif', sans: 'Arial, Helvetica, sans-serif', mono: 'Consolas, ui-monospace, monospace'};
function applyFont() {
  const size = Math.min(24, Math.max(11, Number($('font-size').value) || 13));
  const family = Object.hasOwn(fontFamilies, $('font-family').value) ? $('font-family').value : 'system';
  $('font-size').value = size;
  document.documentElement.style.setProperty('--conversation-size', size + 'px');
  document.documentElement.style.setProperty('--conversation-font', fontFamilies[family]);
  try { localStorage.setItem('harken.font', JSON.stringify({size, family})); } catch {}
}
try {
  const font = JSON.parse(localStorage.getItem('harken.font') || 'null');
  if (font) { $('font-size').value = Number(font.size) || 13; $('font-family').value = Object.hasOwn(fontFamilies, font.family) ? font.family : 'system'; }
} catch {}
applyFont();
$('font-size').addEventListener('change', applyFont);
$('font-family').addEventListener('change', applyFont);
$('font-reset').onclick = () => { $('font-size').value = 13; $('font-family').value = 'system'; applyFont(); };
const sendShortcut = $('send-shortcut');
try { sendShortcut.value = localStorage.getItem('harken.sendShortcut') === 'mod-enter' ? 'mod-enter' : 'enter'; } catch {}
sendShortcut.addEventListener('change', () => {
  try { localStorage.setItem('harken.sendShortcut', sendShortcut.value); } catch {}
});
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const modPressed = event => isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
document.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (modPressed(event) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'm') {
    event.preventDefault(); if (!event.repeat) $('model-trigger').click(); return;
  }
  if (!$('model-popup').hidden && modPressed(event) && event.shiftKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    if (!event.repeat) {
      const keys = Object.keys(providerNames), active = inspectedProvider || threads.find(t => t.id === selected)?.cli || keys[0];
      inspectedProvider = keys[(keys.indexOf(active) + (event.key === 'ArrowDown' ? 1 : keys.length - 1)) % keys.length];
      $('model-search').value = ''; updatePicker();
    }
    return;
  }
  if (!$('model-popup').hidden && ['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    if (event.key === 'ArrowLeft') $('provider-rail').querySelector('button.current')?.focus();
    else $('model-search').focus();
    return;
  }
  if (desktop && modPressed(event) && !event.altKey && !event.shiftKey && /^[1-9]$/.test(event.key) && $('model-popup').hidden) {
    const target = $('projects').querySelectorAll('button.thread')[Number(event.key) - 1];
    if (target) { event.preventDefault(); if (!event.repeat) target.click(); }
    return;
  }
  if (event.target === $('prompt') && event.key === 'Enter' && !event.altKey && $('model-popup').hidden) {
    // T3-style idle composer: Enter sends; Shift+Enter always adds a newline.
    // Queue/steer and send-and-next are unsupported, never aliased to Send.
    const plain = !event.ctrlKey && !event.metaKey;
    const submit = !event.shiftKey && (sendShortcut.value === 'enter' ? plain : modPressed(event));
    if (submit) {
      event.preventDefault();
      if (!event.repeat) {
        if ($('send-button').disabled) explainBlockedSend();
        else $('send-button').click();
      }
    }
    return;
  }
  if (event.key === 'Escape' && !clearPanel.hidden) { event.preventDefault(); cancelClear(); return; }
  if (event.key === 'Escape' && !$('model-popup').hidden) { event.preventDefault(); closePicker(true); }
  if (event.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) { event.preventDefault(); $('search').focus(); }
  if (['ArrowDown', 'ArrowUp'].includes(event.key) && !$('model-popup').hidden) {
    const providers = [...$('provider-rail').querySelectorAll('button')];
    const index = providers.indexOf(document.activeElement);
    event.preventDefault();
    providers[(index + (event.key === 'ArrowDown' ? 1 : providers.length - 1) + providers.length) % providers.length]?.focus();
  }
  if (event.key === 'Tab' && !$('model-popup').hidden) {
    const controls = [$('model-search'), $('picker-close'), ...$('provider-rail').querySelectorAll('button')];
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});
const sidebar = document.querySelector('aside');
const resizeHandle = document.createElement('div');
resizeHandle.id = 'sidebar-resize'; resizeHandle.tabIndex = 0;
resizeHandle.setAttribute('role', 'separator'); resizeHandle.setAttribute('aria-orientation', 'vertical');
resizeHandle.setAttribute('aria-label', 'Resize project sidebar');
sidebar.after(resizeHandle);
let preferredSidebarWidth = 260;
try { preferredSidebarWidth = Number(localStorage.getItem('harken.sidebarWidth')) || 260; } catch {}
function setSidebarWidth(value, persist = true) {
  const max = Math.max(145, Math.min(560, innerWidth - 320));
  const width = Math.round(Math.max(145, Math.min(max, value)));
  sidebar.style.width = width + 'px';
  resizeHandle.setAttribute('aria-valuemin', '145'); resizeHandle.setAttribute('aria-valuemax', String(max));
  resizeHandle.setAttribute('aria-valuenow', String(width));
  if (persist) { preferredSidebarWidth = width; try { localStorage.setItem('harken.sidebarWidth', String(width)); } catch {} }
}
setSidebarWidth(preferredSidebarWidth, false);
let resizing = false;
resizeHandle.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  resizing = true; resizeHandle.setPointerCapture(event.pointerId); document.body.classList.add('resizing-sidebar'); event.preventDefault();
});
resizeHandle.addEventListener('pointermove', event => { if (resizing) setSidebarWidth(event.clientX); });
function endResize() { resizing = false; document.body.classList.remove('resizing-sidebar'); }
resizeHandle.addEventListener('pointerup', endResize); resizeHandle.addEventListener('pointercancel', endResize); resizeHandle.addEventListener('lostpointercapture', endResize);
resizeHandle.addEventListener('dblclick', () => setSidebarWidth(260));
resizeHandle.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
  event.preventDefault(); setSidebarWidth(event.key === 'Home' ? 260 : sidebar.getBoundingClientRect().width + (event.key === 'ArrowRight' ? 10 : -10));
});
window.addEventListener('resize', () => setSidebarWidth(preferredSidebarWidth, false));
function navigation() {
  const nav = $('projects'); nav.replaceChildren();
  const query = $('search').value.toLowerCase();
  const groups = new Map();
  for (const thread of threads) {
    if (cliFilter !== 'all' && thread.cli !== cliFilter) continue;
    if (!(thread.project + thread.title).toLowerCase().includes(query)) continue;
    const key = thread.server + ':' + thread.project;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(thread);
  }
  $('count').textContent = groups.size;
  $('filter-status').textContent = cliFilter === 'codex'
    ? 'Codex adapter not implemented yet. No Codex sessions are exposed.'
    : groups.size ? '' : 'No matching threads.';
  updatePicker();
  for (const items of groups.values()) {
    const heading = document.createElement('div'); heading.className = 'group';
    const projectName = items[0].project.split('/').filter(Boolean).pop() || items[0].project;
    const words = projectName.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    const initials = (words.length > 1 ? words[0][0] + words[1][0] : projectName.slice(0, 2)).toUpperCase();
    let hash = 0; for (const c of items[0].server + ':' + items[0].project) hash = (hash * 31 + c.charCodeAt(0)) | 0;
    const colors = ['#b9c9ee', '#c9b9e9', '#e8baad', '#b3d6c3', '#dfc58f', '#a9d1dc'];
    const badge = document.createElement('span'); badge.className = 'project-initials'; badge.textContent = initials;
    badge.style.setProperty('--project-color', colors[(hash >>> 0) % colors.length]);
    const name = document.createElement('span'); name.className = 'project-name'; name.textContent = projectName;
    heading.append(badge, name);
    heading.title = items[0].server + ' / ' + items[0].project; nav.append(heading);
    for (const thread of items) {
      const button = document.createElement('button'); button.className = 'thread' + (selected === thread.id ? ' active' : '');
      button.setAttribute('aria-pressed', String(selected === thread.id));
      const label = document.createElement('div'); label.className = 'thread-title'; label.textContent = thread.title;
      const state = document.createElement('small'); state.className = 'thread-state'; state.textContent = thread.status;
      const knownStatus = ['idle', 'done', 'working', 'running', 'blocked'].includes(thread.status) ? thread.status : 'unknown';
      state.dataset.status = knownStatus;
      button.title = thread.title + ' / ' + thread.status + ' / ' + thread.server;
      button.append(label, state); button.onclick = () => {
        stopHandsfree(); stopSpeech(false); cancelClear(); selected = thread.id; followConversation = true; restoreDraft(); inspectedProvider = null; closePicker();
        try { localStorage.setItem('harken.selectedThread', selected); } catch {}
        previous = ''; $('messages').replaceChildren(); navigation(); refresh();
      };
      nav.append(button);
    }
  }
}
async function refresh() {
  if (busy || (desktop && !desktopConnected)) return;
  busy = true;
  try {
    const listing = await api('/api/threads');
    const previousThreads = new Map(threads.map(t => [t.id, t]));
    threads = listing.threads.map(t => ({...t, model: previousThreads.get(t.id)?.model || t.model, model_notice: previousThreads.get(t.id)?.model_notice || t.model_notice}));
    sendEnabled = listing.send_enabled === true;
    queueEnabled = listing.queue_enabled === true;
    composer();
    navigation();
    const id = selected;
    const thread = threads.find(t => t.id === id);
    if (id && !thread) {
      $('messages').replaceChildren(); previous = '';
      $('notice').textContent = 'Session ended or identity changed (possibly after /clear). Explicitly select a discovered session again. Previous delivery may remain unknown; Harken will not resend or rebind.';
      stopHandsfree(); stopSpeech(false); selected = null;
      try { localStorage.removeItem('harken.selectedThread'); } catch {}
      $('title').textContent = 'Select a thread'; $('project').textContent = 'WORKSPACE';
      navigation(); composer();
    } else if (thread) {
      $('title').textContent = thread.title; $('project').textContent = thread.project;
      if (sendEnabled) {
        const result = await api('/api/submission?thread=' + encodeURIComponent(id));
        if (id !== selected) return;
        const local = submissions.get(id) || saved('submission', id);
        if (result.submission) {
          const record = {...result.submission, text:local?.text, startedAt:local?.startedAt};
          submissions.set(id, record); save('submission', id, record);
    voiceDelivery(id, record);
          if (record.state === 'observed' && local?.request_id === record.request_id && local?.text !== undefined && (drafts.get(id) ?? saved('draft', id, '')) === local.text) {
            drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
          }
        }
        statusReady.add(id);
        if (queueEnabled) {
          const data = await api('/api/queue?thread=' + encodeURIComponent(id));
          if (id !== selected) return;
          queues.set(id, data.queue);
          if (saved('queueDisconnected', id)) {
            if (!data.queue.continue_when_disconnected) await queueAction('pause');
            save('queueDisconnected', id, null);
          }
          const uncertain = saved('enqueueUnknown', id);
          if (uncertain && data.queue.items?.some(i => i.id === uncertain.item_id && i.text === uncertain.text)) {
            save('enqueueUnknown', id, null);
            if ($('prompt').value === uncertain.text) { drafts.set(id, ''); save('draft', id, ''); $('prompt').value = ''; }
          }
          // POST ticks maintain client presence; the companion also drains all resumed queues. GET never dispatches.
          if (!sending && !queueBusy && !queues.get(id)?.paused && !saved('queueDisconnected', id) && !saved('enqueueUnknown', id) && submissions.get(id)?.state !== 'unknown') await queueAction('tick');
        }
        composer();
      }
      const data = await api('/api/messages?thread=' + encodeURIComponent(id));
      if (id !== selected) return;
      if (data.activity && typeof data.activity.id === 'string' && typeof data.activity.text === 'string') {
        const prior = latestActivities.get(id);
        if (prior?.id !== data.activity.id) {
          const reported = Date.parse(data.activity.timestamp);
          latestActivities.set(id, {...data.activity, changedAt:Number.isFinite(reported) ? Math.min(Date.now(), reported) : Date.now()});
          activityChecks.delete(id);
        }
      }
      updateActivity();
      thread.model = typeof data.model === 'string' && data.model ? data.model : null;
      thread.model_notice = thread.model
        ? 'Last response model reported by the session transcript; the next response may use a different model. Switching is unavailable.'
        : 'No model is recorded in the recent active transcript branch yet.';
      updatePicker(thread);
      $('notice').textContent = data.notice + (data.bounded ? ' Showing a bounded recent window.' : '');
      observeReadback(id, thread.status, data.messages);
      const signature = JSON.stringify(data.messages);
      if (signature !== previous) {
        const view = $('messages');
        const shouldFollow = !previous || followConversation;
        const oldScrollTop = view.scrollTop;
        view.replaceChildren();
        for (const message of data.messages) {
          const article = document.createElement('article'); article.className = message.role;
          const role = document.createElement('div'); role.className = 'role'; role.textContent = message.role === 'user' ? 'YOU' : 'CODING BUDDY';
          const date = typeof message.timestamp === 'string' ? new Date(message.timestamp) : null;
          if (date && Number.isFinite(date.getTime())) {
            const time = document.createElement('time');
            time.dateTime = date.toISOString();
            time.textContent = date.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
            time.title = date.toLocaleString();
            role.append(time);
          }
          const text = document.createElement('div'); text.className = 'markdown'; text.append(renderMarkdown(message.text));
          article.append(role, text);
          if (message.role === 'assistant') {
            const read = document.createElement('button'); read.type = 'button'; read.textContent = 'Read aloud';
            read.className = 'read-aloud'; read.onclick = () => speakText(readableText(text)); role.append(read);
          }
          view.append(article);
        }
        previous = signature;
        composer();
        followConversation = shouldFollow;
        view.scrollTop = shouldFollow ? view.scrollHeight : oldScrollTop;
        if (shouldFollow) requestAnimationFrame(() => { if (followConversation) view.scrollTop = view.scrollHeight; });
      }
    }
    $('connection').textContent = sendEnabled ? 'Connected / coordinated LIVE' : 'Connected / read only';
    for (const badge of document.querySelectorAll('.badge')) badge.textContent = sendEnabled ? 'Coordinated LIVE' : 'Read only';
  } catch (error) {
    if (handsfree) stopHandsfree();
    if (selected && queueEnabled && !queues.get(selected)?.continue_when_disconnected) save('queueDisconnected', selected, true);
    statusReady.clear(); composer();
    if (desktop && !desktopConnected) return;
    const failure = String(error.message || error);
    if (desktop && (failure.includes('Companion rejected the token.') || failure.startsWith('SSH exited.'))) {
      desktopConnected = false;
      $('connection').textContent = 'Reconnect required';
      $('notice').textContent = failure + ' Enter the companion token and connect again.';
      return;
    }
    $('connection').textContent = desktop || token ? 'Disconnected / retrying' : 'Access URL required';
    $('notice').textContent = desktop ? String(error.message || error) : token ? error.message : 'Open the private URL printed by the companion to connect.';
  } finally { busy = false; }
}
const widthSetting = $('conversation-width');
try { widthSetting.value = localStorage.getItem('harken.conversationWidth') === 'full' ? 'full' : 'default'; } catch {}
function applyWidth() {
  document.body.classList.toggle('full-width', widthSetting.value === 'full');
}
applyWidth();
widthSetting.addEventListener('change', () => {
  applyWidth();
  try { localStorage.setItem('harken.conversationWidth', widthSetting.value); } catch {}
});
for (const button of document.querySelectorAll('[data-cli]')) button.onclick = () => {
  cliFilter = button.dataset.cli;
  for (const item of document.querySelectorAll('[data-cli]')) item.setAttribute('aria-pressed', String(item === button));
  navigation();
};
$('search').addEventListener('input', navigation);
window.addEventListener('focus', refresh);
function clearConnectionView() {
  stopHandsfree(); stopSpeech(false); dictProviders = []; $('dict-provider').replaceChildren();
  threads = []; selected = null; previous = ''; sendEnabled = false; statusReady.clear(); submissions.clear(); drafts.clear(); $('prompt').value = ''; composer();
  navigation(); $('messages').replaceChildren();
  $('title').textContent = 'Select a thread'; $('project').textContent = 'WORKSPACE';
}
if (desktop) {
  $('desktop-connect').hidden = false;
  $('connection').textContent = 'Not connected';
  $('desktop-connect').addEventListener('submit', async event => {
    event.preventDefault();
    desktopConnected = false; connectionGeneration++; clearConnectionView();
    $('connect-button').disabled = true; $('disconnect-button').disabled = true;
    $('connection').textContent = 'Verifying SSH and companion...';
    const secret = $('companion-token').value;
    $('companion-token').value = '';
    try {
      await invoke('connect', {target: $('ssh-target').value.trim(), token: secret});
      desktopConnected = true; $('notice').textContent = 'Connected to existing companion.';
      void loadDictationProviders();
    } catch (error) {
      $('connection').textContent = 'Not connected'; $('notice').textContent = String(error.message || error);
    } finally { $('connect-button').disabled = false; $('disconnect-button').disabled = false; }
    refresh();
  });
  $('disconnect-button').addEventListener('click', async () => {
    if (selected && queueEnabled && !queues.get(selected)?.continue_when_disconnected) { save('queueDisconnected', selected, true); await queueAction('pause'); }
    desktopConnected = false; connectionGeneration++; clearConnectionView();
    await invoke('disconnect');
    $('connection').textContent = 'Disconnected'; $('notice').textContent = 'SSH forwarding stopped. Token discarded.';
  });
}
// Dictation is browser-first: native webview microphone/transport support is not claimed.
const dictationPanel = document.createElement('details');
dictationPanel.id = 'dictation';
dictationPanel.innerHTML = `<summary>Voice settings and results</summary><div class="dictation-controls"><select id="dict-provider" aria-label="Dictation provider"></select><button id="dict-delete" type="button">Delete audio/results</button></div><label>Vocabulary hints (one term or phrase per line; 80 words / 1000 bytes)<textarea id="dict-vocab" maxlength="1000" rows="2"></textarea></label><label><input id="dict-context" type="checkbox"> Include vocabulary hints for single transcription</label><p id="dict-consent-label"></p><p id="dict-privacy"></p><div class="dictation-controls"><button id="dict-transcribe" type="button">Transcribe (1 paid call)</button><button id="dict-compare" type="button">Compare hints off/on (2 paid calls)</button></div><p id="dict-status" role="status">Dictate with Ctrl/Cmd+Shift+D. Stop transcribes into your draft; never auto-Send.</p><div id="dict-results"></div><small>No automatic sending, session context, correction rewriting, or learning. Adaptive vocabulary is future work. Hands-free sending is a separate explicit opt-in below.</small>`;
$('prompt').closest('.composer').before(dictationPanel);
const dictMic = document.createElement('button');
dictMic.id = 'dict-record'; dictMic.type = 'button';
$('send-button').before(dictMic);
const dictNotice = document.createElement('div');
dictNotice.id = 'dict-notice';
const dictStatus = dictationPanel.querySelector('#dict-status');
dictNotice.append(dictStatus);
dictMic.before(dictNotice);
const dictMicGlyph = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg>';
const recordingProgress = document.createElement('div');
recordingProgress.id = 'recording-progress'; recordingProgress.hidden = true;
recordingProgress.setAttribute('role', 'status');
const recordingClock = document.createElement('span'); recordingClock.textContent = 'Recording 0:00';
const recordingMeter = document.createElement('meter'); recordingMeter.min = 0; recordingMeter.max = 1;
recordingMeter.setAttribute('aria-label', 'Microphone input level');
recordingMeter.hidden = true;
const recordingDots = document.createElement('span'); recordingDots.className = 'recording-dots';
recordingDots.setAttribute('aria-hidden', 'true');
for (let i = 0; i < 5; i++) recordingDots.append(document.createElement('i'));
recordingProgress.append(recordingDots, recordingClock, recordingMeter);
$('prompt').after(recordingProgress);
let audioContext = null, audioAnalyser = null, audioSamples = null;
function stopInputMeter() {
  if (audioContext) audioContext.close().catch(() => {});
  audioContext = null; audioAnalyser = null; audioSamples = null;
  recordingProgress.hidden = true;
}
let dictTarget = null, dictAbort = null;
let dictClip = null, dictRecorder = null, dictStream = null, dictPending = false, dictTimer = null, dictStarting = false, dictDeleted = 0;
let dictProviders = [];
function dictProvider() { return dictProviders.find(p => p.id === $('dict-provider').value); }
function dictState() {
  const local = dictProvider()?.local === true;
  const hasCost = dictProvider()?.has_cost !== false;
  $('dict-transcribe').textContent = hasCost ? 'Transcribe (1 paid call)' : 'Transcribe (1 local run)';
  $('dict-compare').textContent = hasCost ? 'Compare hints off/on (2 paid calls)' : 'Compare hints off/on (2 local runs)';
  $('dict-consent-label').textContent = local ? 'For this tab, allow recordings and optional vocabulary to the companion host / VDI for local processing. Stop transcribes once and appends to the original draft, never Send.' : 'For this selected cloud provider, allow audio and optional vocabulary upload. Stop (including the 60-second limit) makes one billed transcription call and appends to the original draft, never Send.';
  $('dict-privacy').textContent = local ? 'Local CPU processing: no service charge, no cloud audio upload. Audio travels to the companion host / VDI through your localhost connection.' : 'Cloud processing: provider pricing and retention policies apply. Stop or the 60-second limit makes one billed request after consent.';
  $('dict-record').disabled = dictPending || dictStarting;
  const recording = Boolean(dictRecorder);
  const label = dictStarting ? 'Starting microphone' : dictPending ? 'Transcribing' : recording ? 'Stop recording and transcribe' : 'Start dictation';
  dictMic.setAttribute('aria-label', label);
  dictMic.title = label + ' (Ctrl/Cmd+Shift+D)' + (recording ? '; Escape discards' : '');
  dictMic.setAttribute('aria-busy', String(dictStarting || dictPending));
  dictMic.classList.toggle('recording', recording);
  dictMic.innerHTML = dictStarting || dictPending ? '<span class="dict-spinner" aria-hidden="true"></span>' : recording ? '<span class="dict-stop" aria-hidden="true"></span>' : dictMicGlyph;
  for (const id of ['dict-transcribe', 'dict-compare']) $(id).disabled = dictPending || !dictClip || Boolean(dictRecorder) || !$('dict-provider').value;
  $('dict-provider').disabled = dictPending || dictStarting || Boolean(dictRecorder);
  $('dict-delete').disabled = false;
}
function dictStop() {
  stopInputMeter();
  if (dictRecorder?.state === 'recording') dictRecorder.stop();
  dictStream?.getTracks().forEach(t => t.stop());
  clearInterval(dictTimer);
}
$('dict-provider').onchange = () => { if (handsfree) stopHandsfree(); dictState(); };
$('dict-delete').onclick = () => {
  if (handsfree) stopHandsfree();
  dictDeleted++; dictAbort?.abort(); dictStop(); dictClip = null; $('dict-results').replaceChildren();
  $('dict-status').textContent = 'Audio and results deleted from this tab.'; dictState();
};
$('dict-record').onclick = async () => {
  if (dictPending || dictStarting) return;
  if (dictRecorder) { dictStop(); return; }
  if (!dictProvider()?.configured) {
    dictationPanel.open = true;
    $('dict-status').textContent = 'Choose a configured dictation provider first.';
    $('dict-provider').focus(); return;
  }
  if (!selected || $('prompt').disabled) { $('dict-status').textContent = 'Select an editable thread draft before recording.'; return; }
  dictTarget = selected;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    $('dict-status').textContent = 'Recording unavailable: this browser/WebView needs a secure context, MediaRecorder and getUserMedia. Check microphone permissions or use a supported localhost browser.'; return;
  }
  dictStarting = true; dictState();
  const revision = dictDeleted;
  try {
    dictStream = await navigator.mediaDevices.getUserMedia({audio:true});
    if (revision !== dictDeleted) { dictStream.getTracks().forEach(t => t.stop()); return; }
    const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find(m => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error('No supported audio recording format');
    dictClip = null; $('dict-results').replaceChildren();
    const recorder = new MediaRecorder(dictStream, {mimeType:mime});
    dictRecorder = recorder;
    const chunks = []; let size = 0, oversized = false; const started = Date.now();
    recorder.ondataavailable = event => {
      size += event.data.size;
      if (size > 10 * 1024 * 1024) { oversized = true; dictStop(); }
      else if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stopInputMeter();
      dictStream?.getTracks().forEach(t => t.stop()); clearInterval(dictTimer); dictRecorder = null;
      if (revision !== dictDeleted) { dictState(); return; }
      if (handsfree && vadVoice < 100) { dictClip = null; dictState(); setTimeout(() => resumeHandsfree(voiceEpoch), 0); return; }
      dictClip = !oversized && size ? new Blob(chunks, {type:mime}) : null;
      $('dict-status').textContent = dictClip ? 'Clip ready in memory. Choose provider and explicitly transcribe; you can reuse this clip.' : 'Recording empty or over 10 MiB; record again.';
      dictState();
      if (dictClip) void dictTranscribe(false, true);
    };
    recorder.onerror = () => { dictDeleted++; dictStop(); dictClip = null; $('dict-status').textContent = 'Recording failed. Record again.'; };
    recorder.start(250);
    recordingClock.textContent = 'Recording 0:00'; recordingMeter.value = 0;
    recordingProgress.hidden = false;
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (Context) {
        audioContext = new Context(); audioAnalyser = audioContext.createAnalyser(); audioAnalyser.fftSize = 256;
        audioContext.createMediaStreamSource(dictStream).connect(audioAnalyser);
        audioSamples = new Uint8Array(audioAnalyser.fftSize);
        await audioContext.resume();
        if (revision !== dictDeleted) { stopInputMeter(); return; }
      }
    } catch { /* Timer still works if audio-level inspection is unavailable. */ }
    if (handsfree && (!audioAnalyser || audioContext?.state === 'suspended')) { stopHandsfree(); voiceState('Stopped: WebAudio level detection unavailable'); return; }
    $('dict-status').textContent = 'Microphone recording / 0s';
    dictTimer = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      recordingClock.textContent = 'Recording ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      if (audioAnalyser && audioSamples) {
        audioAnalyser.getByteTimeDomainData(audioSamples);
        const rms = Math.sqrt(audioSamples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / audioSamples.length);
        recordingMeter.value = Math.min(1, rms * 5);
        if (handsfree) {
          const now = Date.now();
          const elapsed = Math.min(150, Math.max(0, now - vadSampleAt)); vadSampleAt = now;
          const threshold = Math.max(0.008, Math.min(0.025, vadNoise * 2));
          const speech = rms > threshold;
          if (speech) { vadVoice += elapsed; vadLast = now; }
          else if (rms < threshold * 0.7) vadNoise = vadNoise * 0.98 + rms * 0.02;
          const heard = vadVoice >= 100;
          voiceState(speech ? 'Hearing speech' : heard ? 'Waiting for pause / ' + Math.min(1.2, (now - vadLast) / 1000).toFixed(1) + 's' : 'Listening / no speech detected yet');
          recordingClock.textContent += speech ? ' / Hearing speech' : heard ? ' / Waiting for pause' : ' / Listening';
          if (heard && now - vadLast >= 1200) dictStop();
          if (selected !== voiceThread) stopHandsfree();
        }
      }
      $('dict-status').textContent = 'Microphone recording / ' + seconds + 's (60s limit)';
      if (seconds >= 60) dictStop();
    }, 50);
  } catch {
    dictStream?.getTracks().forEach(t => t.stop()); dictRecorder = null;
    if (handsfree) stopHandsfree();
    $('dict-status').textContent = 'Microphone unavailable: check permission/device, HTTPS or localhost, and supported recording formats.';
  } finally { dictStarting = false; dictState(); }
};
// Settings may close without ending capture. Escape discards, never transcribes.
window.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape' && (dictStarting || dictRecorder)) {
    event.preventDefault(); event.stopImmediatePropagation(); $('dict-delete').click();
    $('dict-status').textContent = 'Recording discarded. Nothing transcribed or sent.'; return;
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'd') {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.repeat) dictMic.click();
  }
}, true);
window.addEventListener('pagehide', () => { dictDeleted++; dictStop(); dictClip = null; });
async function dictTranscribe(compare, autoAppend = false) {
  if (dictPending || !dictClip || dictRecorder) return;
  const clip = dictClip, provider = $('dict-provider').value, vocabulary = $('dict-vocab').value;
  const revision = dictDeleted, target = dictTarget, loopEpoch = voiceEpoch, loopCapture = handsfree;
  if (new TextEncoder().encode(vocabulary).length > 1000 || vocabulary.trim().split(/\s+/).filter(Boolean).length > 80) {
    $('dict-status').textContent = 'Vocabulary exceeds 1000 bytes / 80 words.'; return;
  }
  const controller = new AbortController(); dictAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 110000);
  dictPending = true; dictState(); if (loopCapture) voiceState('Transcribing');
  const contexts = compare ? [false, true] : [$('dict-context').checked];
  const unit = dictProvider()?.has_cost === false ? 'local runs (no service charge)' : 'paid calls';
  const progressStarted = Date.now();
  let comparisonPass = 1;
  const showProgress = () => {
    const elapsed = Math.floor((Date.now() - progressStarted) / 1000);
    $('dict-status').textContent = (compare ? 'Comparing ' + comparisonPass + '/2' : 'Transcribing') + ' / ' + elapsed + 's / ' + (dictProvider()?.local ? 'Local CPU processing' : 'Waiting for speech provider') + (elapsed >= 10 ? '. Still working; no partial transcript available yet.' : '');
  };
  showProgress();
  const progressTimer = setInterval(showProgress, 1000);
  try {
    const bytes = new Uint8Array(await clip.arrayBuffer()); let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const audio_base64 = btoa(binary);
    for (const context of contexts) {
      comparisonPass = contexts.indexOf(context) + 1; showProgress();
      // Delete/Stop invalidates late native replies; IPC cannot cancel a POST
      // already processing. Never start a comparison's second call after discard.
      if (revision !== dictDeleted || controller.signal.aborted) return;
      const payload = {provider, audio_base64, mime:clip.type, vocabulary:context ? vocabulary : '', context};
      let result;
      if (desktop) result = await invoke('dictation_transcribe', {payload});
      else {
        const response = await fetch('/api/dictation', {method:'POST', signal:controller.signal, headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload)});
        result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Transcription failed. No retry.');
      }
      if (revision !== dictDeleted || controller.signal.aborted) return;
      const row = document.createElement('section'), label = document.createElement('small'), text = document.createElement('pre'), insert = document.createElement('button');
      label.textContent = result.provider + ' / ' + result.model + ' / hints ' + (context ? 'on' : 'off');
      text.textContent = result.text || '(No speech recognized)';
      insert.type = 'button'; insert.textContent = 'Append to CURRENT thread draft (never send)';
      insert.onclick = () => {
        if (!selected || $('prompt').disabled || !result.text) { $('dict-status').textContent = 'Select an editable thread draft before inserting.'; return; }
        $('prompt').value += ($('prompt').value ? '\n' : '') + result.text;
        $('prompt').dispatchEvent(new Event('input', {bubbles:true}));
        $('prompt').focus();
      };
      row.append(label, text, insert); $('dict-results').append(row);
      if (loopCapture) {
        voiceTranscript(result.text || '', loopEpoch, target);
      } else if (autoAppend && !compare && target && selected === target && !$('prompt').disabled && result.text) {
        if (result.text.trim().toLowerCase().replace(/[.,!?;:]+$/g, '') === 'send it') voiceResult('Heard "send it" in ordinary dictation mode: NOT sent. Enable Start hands-free to use voice commands.');
        $('prompt').value += ($('prompt').value ? '\n' : '') + result.text;
        $('prompt').dispatchEvent(new Event('input', {bubbles:true}));
      } else if (autoAppend) dictationPanel.open = true;
    }
    $('dict-status').textContent = autoAppend && selected === target ? 'Transcript added to draft. Not sent.' : 'Results ready for review. Nothing sent.';
  } catch (error) { if (revision === dictDeleted) { if (loopCapture) stopHandsfree(); $('dict-status').textContent = String(error.message || 'Transcription failed; no retry.'); dictationPanel.open = true; } }
  finally { clearInterval(progressTimer); clearTimeout(timeout); dictAbort = null; dictPending = false; dictState(); if (loopCapture) setTimeout(() => resumeHandsfree(loopEpoch), 0); }
}
$('dict-transcribe').onclick = () => dictTranscribe(false);
$('dict-compare').onclick = () => dictTranscribe(true);
function loadDictationProviders() {
  const generation = connectionGeneration;
  return api('/api/dictation/providers').then(data => {
    if (generation !== connectionGeneration) return;
    $('dict-provider').replaceChildren();
    dictProviders = data.providers;
    for (const p of data.providers) {
      const option = document.createElement('option'); option.value = p.id;
      option.textContent = p.id + ' / ' + p.model + (p.local ? ' / no service charge' : ' / paid') + (p.configured ? '' : ' (host setup missing)'); option.disabled = !p.configured;
      $('dict-provider').append(option);
    }
    const configured = data.providers.find(p => p.configured && p.local) || data.providers.find(p => p.configured);
    $('dict-provider').value = configured?.id || ''; dictState();
  }).catch(() => { $('dict-status').textContent = 'Dictation provider configuration unavailable; check companion authentication.'; });
}
if (!desktop) void loadDictationProviders();
// Opt-in voice loop shared by browser and native WebView. Every async continuation is bound to an epoch/thread.
let handsfree = false, voiceEpoch = 0, voiceThread = null, speechEpoch = 0, speaking = false;
let vadVoice = 0, vadLast = 0, vadNoise = 0.004, vadSampleAt = 0;
const voiceControls = document.createElement('div'); voiceControls.className = 'dictation-controls';
voiceControls.innerHTML = '<button id="handsfree" type="button" aria-pressed="false">Start hands-free (local only)</button><button id="speech-stop" type="button">Stop readback</button><label><input id="auto-read" type="checkbox"> Auto-read new responses (local voice)</label><span id="voice-state" role="status">Stopped</span>';
dictationPanel.append(voiceControls);
dictMic.after($('handsfree'));
const readSnapshots = new Map(), readSpoken = new Map();
const voiceFeedback = document.createElement('div'); voiceFeedback.id = 'voice-feedback';
voiceFeedback.setAttribute('role', 'status'); voiceFeedback.hidden = true;
$('prompt').before(voiceFeedback);
let voiceFeedbackTimer = null, voiceSendTracking = null;
function voiceResult(text) {
  clearTimeout(voiceFeedbackTimer);
  voiceFeedback.textContent = text; voiceFeedback.hidden = false;
}
function voiceDelivery(thread, record) {
  if (!voiceSendTracking || voiceSendTracking.thread !== thread || !record) return;
  if (voiceSendTracking.requestId && voiceSendTracking.requestId !== record.request_id) return;
  if (!voiceSendTracking.requestId) return;
  if (record.state === 'observed') {
    voiceResult('Delivered to Coding Buddy.'); voiceSendTracking = null;
    voiceFeedbackTimer = setTimeout(() => { voiceFeedback.hidden = true; }, 3500);
  } else if (record.state === 'submitted') voiceResult('Message submitted. Waiting for delivery confirmation...');
  else if (record.state === 'rejected') { voiceResult('Not sent: ' + record.detail); voiceSendTracking = null; }
  else if (record.state === 'unknown' && !sending) voiceResult('Delivery not confirmed. Check the terminal; do not repeat.');
}
function voiceState(text) {
  $('voice-state').textContent = text;
  $('handsfree').title = handsfree ? 'Hands-free ON: speak, pause, review draft, then say send it.' : 'Hands-free OFF: ordinary dictation does not execute voice commands.';
}
function readableText(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('pre, code, .code-block, [hidden], [aria-hidden="true"], .thinking, .tool').forEach(n => n.remove());
  return copy.textContent.trim();
}
function messageSpeech(message) { const node = document.createElement('div'); node.append(renderMarkdown(message.text)); return readableText(node); }
function observeReadback(id, status, messages) {
  const current = new Map(messages.filter(m => m.role === 'assistant' && typeof m.id === 'string').map(m => [m.id, messageSpeech(m)]));
  const prior = readSnapshots.get(id); readSnapshots.set(id, current);
  if (!$('auto-read')?.checked || !prior) return;
  const pending = readPending.get(id) || new Map();
  for (const [key, text] of current) if (prior.get(key) !== text) pending.set(key, text);
  readPending.set(id, pending);
  if (!['idle', 'done'].includes(status) || speaking) return;
  // Filter the chronological transcript once. Never put the newest response
  // before older progress records accumulated while the session was working.
  const fresh = [...current].filter(([key, text]) => text &&
    readSpoken.get(id + key) !== text &&
    (prior.get(key) !== text || pending.get(key) === text));
  if (fresh.length) {
    const started = speakText(fresh.map(([, text]) => text).join('\n'), () => {
      for (const [key, text] of fresh) readSpoken.set(id + key, text);
      const remaining = readPending.get(id);
      for (const [key, text] of fresh) if (remaining?.get(key) === text) remaining.delete(key);
    });
    if (!started) voiceResult('Read-back waiting: no local browser voice is available. Check browser/system speech voices.');
  }
}
const readPending = new Map();
let activeUtterance = null;
let readbackVoiceUri = null;
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if ($('auto-read')?.checked) refresh(); });
// Baseline is captured at enable; old messages are never backfilled.
$('auto-read').onchange = () => { readPending.clear(); readSnapshots.clear(); };
function stopSpeech(resume = true) {
  speechEpoch++; speaking = false; window.speechSynthesis?.cancel();
  const epoch = voiceEpoch;
  if (resume) setTimeout(() => resumeHandsfree(epoch), 300); else voiceState(handsfree ? 'Draft ready' : 'Stopped');
}
function speakText(text, onComplete = null) {
  const voices = window.speechSynthesis?.getVoices().filter(v => v.localService === true) || [];
  const voice = voices.find(v => v.voiceURI === readbackVoiceUri) || voices.find(v => /^en\b/i.test(v.lang)) || voices[0];
  if (voice) readbackVoiceUri = voice.voiceURI;
  if (!voice || !text || !window.SpeechSynthesisUtterance) { voiceState('Local readback unavailable (no local voice/text)'); return false; }
  stopSpeech(false);
  const epoch = voiceEpoch, speech = ++speechEpoch, thread = selected;
  if (handsfree) { dictDeleted++; dictAbort?.abort(); dictStop(); }
  speaking = true; voiceState('Speaking');
  const utterance = new SpeechSynthesisUtterance(text); utterance.voice = voice;
  utterance.volume = 1; utterance.rate = 1; utterance.pitch = 1;
  // Keep a reference: some browser speech engines otherwise drop queued utterances.
  activeUtterance = utterance;
  utterance.onend = () => {
    if (speech !== speechEpoch) return;
    speaking = false; activeUtterance = null;
    onComplete?.();
    if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
  };
  utterance.onerror = event => {
    if (speech !== speechEpoch) return;
    speaking = false; activeUtterance = null;
    $('auto-read').checked = false;
    voiceResult('Read-back failed (' + (event.error || 'browser speech error') + '). Click Read aloud to retry; auto-read paused.');
    if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
  };
  try { window.speechSynthesis.speak(utterance); return true; }
  catch { speaking = false; activeUtterance = null; voiceResult('Browser blocked read-back. Click Read aloud to start playback.'); return false; }
}
$('speech-stop').onclick = () => stopSpeech();
function stopHandsfree() {
  handsfree = false; voiceEpoch++; voiceThread = null;
  dictDeleted++; dictAbort?.abort(); dictStop(); dictClip = null;
  $('handsfree')?.setAttribute('aria-pressed', 'false');
  if ($('handsfree')) $('handsfree').textContent = 'Hands-free';
  if ($('voice-state')) voiceState('Stopped');
}
function resumeHandsfree(epoch) {
  if (!handsfree || epoch !== voiceEpoch || speaking || selected !== voiceThread) return;
  if (dictProvider()?.local !== true || !dictProvider()?.configured) { stopHandsfree(); return; }
  if (dictPending || dictStarting || dictRecorder) return;
  voiceState('Listening'); vadVoice = 0; vadLast = 0; vadNoise = 0.004; vadSampleAt = Date.now();
  dictMic.click();
}
$('handsfree').onclick = () => {
  if (handsfree) { stopHandsfree(); return; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !selected || !dictProvider()?.configured || dictProvider()?.local !== true || !(window.AudioContext || window.webkitAudioContext) || dictPending || dictStarting || dictRecorder) {
    voiceState('Hands-free requires an idle microphone, selected thread, configured LOCAL provider, secure microphone capture and WebAudio in this browser/WebView.'); return;
  }
  handsfree = true; voiceThread = selected; voiceEpoch++;
  // Hands-free includes response playback; baseline already excludes old messages.
  $('auto-read').checked = true;
  readPending.clear();
  $('handsfree').setAttribute('aria-pressed', 'true'); $('handsfree').textContent = 'Stop listening';
  voiceResult('Hands-free ON. Speak your prompt, pause, review the draft, then say "send it" separately.');
  resumeHandsfree(voiceEpoch);
};
function voiceTranscript(text, epoch, target) {
  if (!handsfree || epoch !== voiceEpoch || target !== selected || target !== voiceThread) return;
  const command = text.trim().toLowerCase().replace(/[.,!?;:]+$/g, '').trim();
  const phrases = text.toLowerCase().split(/[.!?\n]+/).map(s => s.trim()).filter(Boolean);
  const repeated = phrases.some((phrase, i) => phrase === phrases[i + 1] && phrase === phrases[i + 2]);
  const ambiguousCommand = (command.match(/\b(?:send it|stop listening|discard)\b/g) || []).length > 1;
  if (repeated || ambiguousCommand) {
    stopHandsfree();
    voiceState('Paused: ambiguous or repeated speech. Review the raw result; draft unchanged.');
    dictationPanel.open = true;
    return;
  }
  if (command === 'stop listening') { stopHandsfree(); return; }
  if (command === 'discard') { $('prompt').value = ''; $('prompt').dispatchEvent(new Event('input')); voiceState('Draft ready (cleared)'); return; }
  if (command === 'send it') {
    composer();
    if ($('prompt').value.trim() && !/^[\s]*[\/<]/.test($('prompt').value) && !$('send-button').disabled) {
      voiceSendTracking = {thread:selected, requestId:null};
      voiceResult('Heard: "send it". ' + (shouldQueue() ? 'Adding draft to queue...' : 'Submitting draft...') + ' Watch the message in the conversation; do not repeat.');
      void submitPrompt(false);
    } else {
      const reason = !$('prompt').value.trim() ? 'There is no draft to send; the previous one may already be submitted.' : /^[\s]*[\/<]/.test($('prompt').value) ? 'Voice sending commands is not supported.' : $('send-button').title;
      voiceResult('Heard: "send it". NOT SENT: ' + reason);
      voiceState('Draft ready; not sent');
    }
    return;
  }
  if (text.trim()) { $('prompt').value += ($('prompt').value ? '\n' : '') + text; $('prompt').dispatchEvent(new Event('input')); }
  voiceState('Draft ready');
}
window.addEventListener('keydown', event => { if (event.key === 'Escape' && handsfree) { event.preventDefault(); stopHandsfree(); } }, true);
window.addEventListener('pagehide', () => { stopHandsfree(); stopSpeech(false); });
dictState();
restoreDraft(); refresh(); setInterval(refresh, 3000);
