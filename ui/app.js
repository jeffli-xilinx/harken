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
let sendEnabled = false, acknowledged = false, sending = false;
const drafts = new Map(), submissions = new Map(), statusReady = new Set();
const scope = () => desktop ? $('ssh-target').value.trim() : location.host;
const storageKey = (kind, id) => 'harken.' + kind + '.' + scope() + '.' + id;
function saved(kind, id, fallback = null) {
  try { return JSON.parse(sessionStorage.getItem(storageKey(kind, id))) ?? fallback; } catch { return fallback; }
}
function save(kind, id, value) {
  try { sessionStorage.setItem(storageKey(kind, id), JSON.stringify(value)); } catch {}
}
function composer() {
  const thread = threads.find(t => t.id === selected);
  const record = submissions.get(selected) || saved('submission', selected);
  const pending = record && ['unknown', 'submitted'].includes(record.state);
  const available = sendEnabled && acknowledged && thread && ['idle', 'done'].includes(thread.status) && !pending && !sending && statusReady.has(selected) && (!desktop || desktopConnected);
  // Drafting is local and must not depend on agent readiness or send consent.
  $('prompt').disabled = !thread;
  $('prompt').placeholder = thread ? 'Write a message...' : 'Select a thread to write a message...';
  $('send-button').disabled = !available || !$('prompt').value.trim();
  $('send-consent').hidden = !sendEnabled;
  $('send-warning').textContent = sendEnabled ? 'Coordinated LIVE mode: NOT fully safe. Herdr has no atomic expected-identity or empty-draft check. No approvals, slash commands, or automatic resend.' : 'Sending and model changes are disabled. No new agent or copied conversation.';
  const reason = !thread ? 'Select a thread.'
    : !sendEnabled ? 'Restart the companion with --enable-send and open its new token URL.'
    : !acknowledged ? 'Check the coordinated-control acknowledgment below to enable Send.'
    : desktop && !desktopConnected ? 'Reconnect to the companion.'
    : sending ? 'Submitting your message... Do not resend.'
    : pending ? (record.state === 'submitted' ? 'Sent to Herdr. Waiting for the message to appear in the session transcript...' : 'Delivery uncertain. Your draft is preserved. Inspect the original terminal; do not resend.')
    : !['idle', 'done'].includes(thread.status) ? 'Waiting for the session to become idle (currently ' + thread.status + ').'
    : !statusReady.has(selected) ? 'Waiting for submission-status verification. Check the connection notice above.'
    : !$('prompt').value.trim() ? 'Type a message.' : 'Ready to send.';
  $('send-button').title = reason;
  $('send-button').textContent = sending ? 'Sending...' : pending ? 'Pending' : 'Send';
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
  if (selected) { drafts.set(selected, $('prompt').value); save('draft', selected, $('prompt').value); }
  composer();
});
$('send-ack').addEventListener('change', () => { acknowledged = $('send-ack').checked; composer(); });
$('send-button').onclick = async () => {
  if ($('send-button').disabled) return;
  const id = selected, generation = connectionGeneration, text = $('prompt').value;
  if (new TextEncoder().encode(text).length > 32768 || /^[\s]*[\/<]/.test(text) || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) {
    $('delivery-status').textContent = 'Rejected locally: use plain text up to 32 KiB, without commands/control characters.'; return;
  }
  const request = {thread: id, request_id: crypto.randomUUID(), text};
  const intent = {state:'unknown', text, request_id:request.request_id, detail:'Sending; outcome not yet known. Do not resend.'};
  submissions.set(id, intent); save('submission', id, intent);
  drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
  followConversation = true;
  sending = true; composer();
  $('messages').scrollTop = $('messages').scrollHeight;
  try {
    let data;
    if (desktop) data = await invoke('send_prompt', {thread:id, requestId:request.request_id, text});
    else {
      const response = await fetch('/api/send', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(request), signal:AbortSignal.timeout(20000)});
      data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Delivery unknown');
    }
    if (generation !== connectionGeneration) return;
    const record = {...data.submission, text};
    submissions.set(id, record); save('submission', id, record);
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
    heading.textContent = items[0].project.split('/').filter(Boolean).pop() || items[0].project;
    heading.title = items[0].server + ' / ' + items[0].project; nav.append(heading);
    for (const thread of items) {
      const button = document.createElement('button'); button.className = 'thread' + (selected === thread.id ? ' active' : '');
      button.setAttribute('aria-pressed', String(selected === thread.id));
      const label = document.createElement('div'); label.textContent = thread.title;
      const state = document.createElement('small'); state.textContent = thread.status + ' / ' + thread.server;
      button.append(label, state); button.onclick = () => {
        selected = thread.id; followConversation = true; restoreDraft(); inspectedProvider = null; closePicker();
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
    threads = listing.threads; sendEnabled = listing.send_enabled === true;
    composer();
    navigation();
    const id = selected;
    const thread = threads.find(t => t.id === id);
    if (id && !thread) {
      $('messages').replaceChildren(); previous = '';
      $('notice').textContent = 'Session ended or changed. Select a verified thread again.';
      selected = null;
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
          const record = {...result.submission, text:local?.text};
          submissions.set(id, record); save('submission', id, record);
          if (record.state === 'observed' && local?.request_id === record.request_id && local?.text !== undefined && (drafts.get(id) ?? saved('draft', id, '')) === local.text) {
            drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
          }
        }
        statusReady.add(id); composer();
      }
      const data = await api('/api/messages?thread=' + encodeURIComponent(id));
      if (id !== selected) return;
      $('notice').textContent = data.notice + (data.bounded ? ' Showing a bounded recent window.' : '');
      const signature = JSON.stringify(data.messages);
      if (signature !== previous) {
        const view = $('messages');
        const shouldFollow = !previous || followConversation;
        const oldScrollTop = view.scrollTop;
        view.replaceChildren();
        for (const message of data.messages) {
          const article = document.createElement('article'); article.className = message.role;
          const role = document.createElement('div'); role.className = 'role'; role.textContent = message.role === 'user' ? 'YOU' : 'ASSISTANT';
          const text = document.createElement('div'); text.className = 'markdown'; text.append(renderMarkdown(message.text));
          article.append(role, text); view.append(article);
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
  threads = []; selected = null; previous = ''; sendEnabled = false; statusReady.clear(); submissions.clear(); drafts.clear(); acknowledged = false; $('send-ack').checked = false; $('prompt').value = ''; composer();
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
    } catch (error) {
      $('connection').textContent = 'Not connected'; $('notice').textContent = String(error.message || error);
    } finally { $('connect-button').disabled = false; $('disconnect-button').disabled = false; }
    refresh();
  });
  $('disconnect-button').addEventListener('click', async () => {
    desktopConnected = false; connectionGeneration++; clearConnectionView();
    await invoke('disconnect');
    $('connection').textContent = 'Disconnected'; $('notice').textContent = 'SSH forwarding stopped. Token discarded.';
  });
}
restoreDraft(); refresh(); setInterval(refresh, 3000);
