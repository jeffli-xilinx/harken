'use strict';
const $ = id => document.getElementById(id) || ({'outgoing-message': outgoingNode, 'outgoing-text': outgoingTextNode, 'delivery-status': deliveryNode})[id];
// Only trusted static SVG enters innerHTML; labels remain text/attributes.
// Claude starburst: pinned T3 asset; see ui/THIRD_PARTY_NOTICES.
const claudeProviderIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" aria-hidden="true" focusable="false" data-provider-icon="claude" preserveAspectRatio="xMidYMid" viewBox="0 0 256 257"><path fill="#D97757" d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z"></path></svg>';
const controlPaths = {
  send: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  pending: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  queue: '<path d="M4 6h12M4 12h8M4 18h8m5-3 3 3-3 3m-4-3h7"/>',
  model: '<rect x="5" y="5" width="14" height="14" rx="4"/><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  handsfree: '<path d="M4 13v-1a8 8 0 0 1 16 0v1M4 12H3v6h4v-6H4m16 0h1v6h-4v-6h3M17 18v1a2 2 0 0 1-2 2h-3"/>',
  stop: '<path d="M4 10h4l5-4v12l-5-4H4zM17 9l5 6m0-6-5 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>'
};
function controlIcon(name) {
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + controlPaths[name] + '</svg>';
}
$('model-trigger').insertAdjacentHTML('afterbegin', controlIcon('model'));
const modelCliLabel = document.createElement('span'); modelCliLabel.id = 'model-cli-label';
$('model-label').before(modelCliLabel);
document.querySelector('.composer-actions').prepend(document.querySelector('.picker-anchor'));
$('settings-trigger').innerHTML = controlIcon('settings');
$('settings-trigger').setAttribute('aria-label', 'Settings'); $('settings-trigger').title = 'Settings';
const settingsDialog = $('settings-dialog');
const shortcutsButton = document.createElement('button'); shortcutsButton.id = 'show-shortcuts'; shortcutsButton.type = 'button'; shortcutsButton.textContent = 'Keyboard shortcuts';
const shortcutsDialog = document.createElement('dialog'); shortcutsDialog.id = 'shortcuts-dialog'; shortcutsDialog.setAttribute('aria-labelledby', 'shortcuts-title');
shortcutsDialog.innerHTML = '<div class="settings-header"><h2 id="shortcuts-title">Keyboard shortcuts</h2><button type="button" id="shortcuts-close" aria-label="Close keyboard shortcuts" autofocus>Close</button></div><div class="settings-body"><p>Mod = Ctrl on Windows/Linux, Cmd on Mac.</p><table><thead><tr><th>Action</th><th>Shortcut</th></tr></thead><tbody id="shortcuts-list"></tbody></table><p>Chrome may reserve Mod+1..9 for browser tabs; use Alt+1..9. Mod+K is desktop-only. Ctrl+Tab switches recent threads in desktop; browsers reserve it for browser tabs. Use Alt+Q in either client. Hold Ctrl/Alt to cycle, Shift reverses, release to switch, Escape cancels.</p><h3>Hands-free voice commands</h3><p>Exact standalone utterances: "submit message", "discard", "stop listening". Voice commands require hands-free mode. Escape stops listening, not the coding agent.</p></div>';
document.body.append(shortcutsDialog);
const shortcutRows = [
  ['Thread switcher', 'Mod+Shift+K'], ['Thread switcher (desktop)', 'Mod+K'],
  ['Thread switcher selection', 'Type a number or search, Up/Down, Enter'],
  ['Recent threads (desktop)', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['Recent threads (browser/desktop)', 'Alt+Q / Alt+Shift+Q'],
  ['Recent thread selection', 'Hold modifier to cycle; release to switch; Escape cancels'],
  ['Numbered thread 1-9', 'Mod+1..9 or Alt+1..9'],
  ['Search sidebar (outside text fields)', '/'],
  ['Model picker', 'Mod+Shift+M'], ['Step provider in picker', 'Mod+Shift+Up/Down'],
  ['Provider list / search', 'Left / Right'], ['Move through providers', 'Up/Down'],
  ['Choose focused provider', 'Enter or Space'], ['Close picker/dialog', 'Escape'],
  ['Send or queue (default)', 'Enter'], ['Newline', 'Shift+Enter'],
  ['Send or queue (optional setting)', 'Mod+Enter'],
  ['Start/stop dictation', 'Mod+Shift+D'], ['Discard recording / stop hands-free', 'Escape'],
  ['Paste screenshot or text', 'Ctrl+V (Cmd+V on Mac)'],
  ['Resize focused sidebar divider', 'Left/Right; Home resets'],
  ['Thread reorder menu', 'Enter/Space, Up/Down, Escape']
];
for (const [action, keys] of shortcutRows) {
  const row = document.createElement('tr');
  for (const value of [action, keys]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
  shortcutsDialog.querySelector('tbody').append(row);
}
document.querySelector('.settings-body').prepend(shortcutsButton);
shortcutsButton.onclick = () => shortcutsDialog.showModal();
$('shortcuts-close').onclick = () => shortcutsDialog.close();
shortcutsDialog.addEventListener('close', () => shortcutsButton.focus());
shortcutsDialog.addEventListener('click', event => {
  if (event.target !== shortcutsDialog) return;
  const rect = shortcutsDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) shortcutsDialog.close();
});
let settingsReturnFocus = null;
function openSettings() {
  if (settingsDialog.open) return;
  settingsReturnFocus = document.activeElement;
  settingsDialog.showModal();
  $('settings-trigger').setAttribute('aria-expanded', 'true');
}
$('settings-trigger').onclick = openSettings;
$('settings-close').onclick = () => settingsDialog.close();
settingsDialog.addEventListener('close', () => {
  $('settings-trigger').setAttribute('aria-expanded', 'false');
  if (settingsReturnFocus?.isConnected) settingsReturnFocus.focus();
});
settingsDialog.addEventListener('click', event => {
  if (event.target !== settingsDialog) return;
  const rect = settingsDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) settingsDialog.close();
});
const desktop = Boolean(window.__TAURI__?.core?.invoke);
const invoke = (command, args) => {
  // The native_stt_* commands run entirely on this Mac and never touch the Harken server, so they
  // are not gated on the server version check.
  if (!['app_info', 'connect', 'disconnect', 'get_json', 'open_external', 'native_stt_status', 'native_stt_prepare', 'native_stt_start', 'native_stt_stop', 'native_stt_transcribe', 'native_stt_wav', 'native_stt_level', 'native_stt_devices', 'native_stt_set_device', 'native_stt_keep_warm', 'native_stt_discard', 'native_voices', 'native_speak', 'native_speak_stop'].includes(command) && (!compatibilityChecked || compatibilityError)) return Promise.reject(new Error(compatibilityError || 'Verify matching Harken versions first.'));
  return window.__TAURI__.core.invoke(command, args);
};
let desktopConnected = false, connectedTarget = '';
let nativeProvider = null;
// True when the macOS app can record from the Mac microphone itself, for any provider. It avoids the web
// view's MediaRecorder, which starts seconds late and clips the beginning of what you say.
let nativeRecorder = false;
let connectionGeneration = 0;
// Release identity of these bundled UI assets; checked against package metadata in tests.
const UI_VERSION = '0.2.3', PROTOCOL_VERSION = 1;
$('release-label').textContent = `Beta v${UI_VERSION}`;
// Strict SemVer, including valid optional prerelease/build identifiers. Compare
// canonical decimal components as strings to avoid numeric precision loss.
function versionLine(version) {
  if (typeof version !== 'string') return null;
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(version);
  if (!match || match[0] !== version) return null;
  // Match Rust semver's u64 component limit without rounding.
  if (match.slice(1, 4).some(n => n.length > 20 || (n.length === 20 && n > '18446744073709551615'))) return null;
  return `${match[1]}.${match[2]}`;
}
function compatibleVersion(version, protocol) {
  const line = versionLine(version);
  return line !== null && line === versionLine(UI_VERSION) && protocol === PROTOCOL_VERSION;
}
let compatibilityChecked = false, compatibilityError = '';
function mutationFetch(...args) {
  if (browserTokenUpdating) return Promise.reject(new Error('Updating connection token. Nothing sent.'));
  if (!compatibilityChecked || compatibilityError) return Promise.reject(new Error(compatibilityError || 'Verify matching Harken versions first.'));
  return fetch(...args);
}
const about = document.createElement('section');
about.setAttribute('aria-labelledby', 'about-title');
about.innerHTML = '<h3 id="about-title">About Harken Beta</h3><p id="about-ui"></p><p id="about-desktop"></p><p id="about-server">Server: not connected</p><p id="about-compatibility" role="status"></p>';
document.querySelector('.settings-body').append(about);
$('about-ui').textContent = `Web UI: ${UI_VERSION} / protocol ${PROTOCOL_VERSION}`;
$('about-desktop').hidden = !desktop;
let desktopVersionError = '';
const desktopInfoReady = desktop ? loadDesktopInfo() : Promise.resolve();
async function loadDesktopInfo() {
  $('about-desktop').textContent = 'Desktop: checking local version...';
  return invoke('app_info').then(info => {
    $('about-desktop').textContent = `Desktop: ${info.version} / protocol ${info.protocol_version}`;
    if (!compatibleVersion(info.version, info.protocol_version)) {
      compatibilityError = `Harken Beta version mismatch: Web UI ${UI_VERSION} / protocol ${PROTOCOL_VERSION}; Desktop ${info.version} / protocol ${info.protocol_version}. Install matching major.minor client/server releases with protocol 1.`;
      desktopVersionError = compatibilityError;
      $('about-compatibility').textContent = compatibilityError;
      $('notice').textContent = compatibilityError;
    }
  }).catch(() => {
    $('about-desktop').textContent = 'Desktop: unknown (legacy client)';
    desktopVersionError = compatibilityError = 'Harken Beta version mismatch: unknown desktop version/protocol. Install matching compatible client/server releases.';
    $('about-compatibility').textContent = compatibilityError;
    $('notice').textContent = compatibilityError;
  });
}
async function checkCompatibility() {
  await desktopInfoReady;
  if (desktopVersionError) throw new Error(desktopVersionError);
  if (compatibilityChecked) {
    if (compatibilityError) throw new Error(compatibilityError);
    return;
  }
  const health = await api('/api/health');
  const version = typeof health.server_version === 'string' ? health.server_version : 'unknown (legacy server)';
  const protocol = health.protocol_version ?? 'unknown (legacy)';
  $('about-server').textContent = `Server: ${version} / protocol ${protocol}`;
  compatibilityError = !compatibleVersion(version, protocol)
    ? `Harken Beta version mismatch: Web UI ${UI_VERSION} / protocol ${PROTOCOL_VERSION}; server ${version} / protocol ${protocol}. Install matching major.minor client/server releases with protocol 1 and reload. Sending and model changes are disabled.` : '';
  compatibilityChecked = true;
  $('about-compatibility').textContent = compatibilityError || `Compatible ${versionLine(UI_VERSION)}.x / protocol ${PROTOCOL_VERSION}. Patch differences are informational; exact versions are shown above.`;
  if (compatibilityError) throw new Error(compatibilityError);
}
let token = desktop ? '' : new URLSearchParams(location.hash.slice(1)).get('token') || '';
// Keep authentication only for this tab's lifetime, including page refreshes.
try {
  if (token) sessionStorage.setItem('harken.token', token);
  else if (!desktop) token = sessionStorage.getItem('harken.token') || '';
} catch {}
history.replaceState(null, '', location.pathname);
let browserTokenUpdating = false;
if (!desktop) {
  const connectionSettings = document.createElement('section');
  connectionSettings.setAttribute('aria-labelledby', 'web-connection-title');
  connectionSettings.innerHTML = '<h3 id="web-connection-title">Connection</h3><form id="web-token-form"><label for="web-token">New Harken server token</label><div class="web-token-row"><input id="web-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="1024" required><button id="web-token-connect" type="submit">Reconnect</button></div><p id="web-token-status" role="status"></p></form>';
  document.querySelector('.settings-body').prepend(connectionSettings);
  $('web-token-form').addEventListener('submit', updateBrowserToken);
  settingsDialog.addEventListener('close', () => { $('web-token').value = ''; });
}
function openTokenSettings() {
  openSettings();
  $('web-token').focus();
}
function offerTokenUpdate() {
  const button = document.createElement('button'); button.id = 'update-token';
  button.type = 'button'; button.textContent = 'Update token'; button.onclick = openTokenSettings;
  $('notice').append(' ', button);
}
async function updateBrowserToken(event) {
  event.preventDefault();
  if (browserTokenUpdating) return;
  const input = $('web-token'), status = $('web-token-status');
  const candidate = input.value.trim(); input.value = '';
  if (!/^[A-Za-z0-9_-]{1,1024}$/.test(candidate)) {
    status.textContent = 'Paste the token only, without spaces or the server URL.'; return;
  }
  if (sending || queueBusy || uploadingScreenshot || switchingModel || interruptBusy || receiptBusy) {
    status.textContent = 'Wait for the current action to finish before updating the token. Nothing retried.'; return;
  }
  browserTokenUpdating = true; $('web-token-connect').disabled = true;
  stopHandsfree(); stopSpeech(false); cancelClear(); composer();
  status.textContent = 'Checking token with the current server...';
  try {
    // Verify against this origin only. Never put a secret in a URL or replay POSTs.
    const response = await fetch('/api/health', {headers:{Authorization:'Bearer ' + candidate}, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(10000)});
    if (response.status === 401) throw new Error('Token rejected. Paste the current token printed by the server.');
    if (!response.ok) throw new Error('Server unavailable. Check that it is running and port forwarding is connected.');
    const health = await response.json();
    if (health.status !== 'ok') throw new Error('Invalid server health response.');
    // Reuse the normal startup path so old requests cannot overwrite new state.
    // Do not clear saved drafts, receipts or queue intent, and never replay them.
    try { sessionStorage.setItem('harken.token', candidate); }
    catch { throw new Error('Tab storage is blocked. Allow session storage to update the token here.'); }
    location.reload();
  } catch (error) {
    status.textContent = error.message?.startsWith('Token rejected') || error.message?.startsWith('Tab storage') || error.message?.startsWith('Invalid server')
      ? error.message : 'Could not reconnect. Check the server and port forwarding, then try again. No messages resent.';
    browserTokenUpdating = false; $('web-token-connect').disabled = false; composer();
  }
}
let threads = [], selected = null, previous = '', busy = false;
try { selected = localStorage.getItem('harken.selectedThread') || null; } catch {}
function normalizeTranscriptMessage(message) {
  // Older running servers can still return a whole CLI command envelope as
  // user text. Normalize at the display boundary too, never by substring or
  // HTML parsing: quoted examples and ordinary assistant prose stay unchanged.
  if (typeof message.text !== 'string' || !['user', 'system'].includes(message.role)) return message;
  const fields = new Map(); let cursor = 0, valid = true;
  for (const match of message.text.matchAll(/<(command-name|command-message|command-args)>([^<]*)<\/\1>/g)) {
    if (message.text.slice(cursor, match.index).trim() || fields.has(match[1])) { valid = false; break; }
    fields.set(match[1], match[2]); cursor = match.index + match[0].length;
  }
  if (valid && fields.size === 3 && !message.text.slice(cursor).trim() && /^\/[A-Za-z0-9][A-Za-z0-9_:-]*$/.test(fields.get('command-name'))) {
    const args = fields.get('command-args').trim();
    message = {...message, role:'system', kind:'command', text:fields.get('command-name') + (args ? ' ' + args : '')};
  }
  if (message.kind === 'command' && message.text === '/clear') {
    // The transcript records the command, not completion. Only the journal's
    // verified lifecycle event should carry a clear-status announcement.
    return {...message, command:'/clear', commandSource:'transcript'};
  }
  return message;
}
function displayTranscriptMessages(messages) {
  const displayed = [];
  const transcriptClear = message => message?.commandSource === 'transcript' && message.command === '/clear';
  const clearStatus = message => message?.command === '/clear' && ['context-clear-requested','context-changed','context-cleared'].includes(message.state);
  for (const message of messages) {
    // Coalesce adjacent copies of the same CLI envelope and prefer a structured
    // status in that run. Keep separate requests and intervening conversation.
    if (transcriptClear(message) && (transcriptClear(displayed.at(-1)) || clearStatus(displayed.at(-1)))) continue;
    if (clearStatus(message) && transcriptClear(displayed.at(-1))) displayed.pop();
    displayed.push(message);
  }
  return displayed;
}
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
    let parsed;
    try { parsed = new URL(href); } catch {}
    if (!/^https?:\/\//i.test(href) || !parsed || parsed.username || parsed.password) link.removeAttribute('href');
    else if (desktop) {
      link.title = 'Open in your browser';
      link.addEventListener('click', event => {
        event.preventDefault();
        invoke('open_external', {url:parsed.href}).catch(error => { $('notice').textContent = String(error.message || error); });
      });
      link.addEventListener('auxclick', event => { event.preventDefault(); });
    } else { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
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
  const response = await fetch(path, {headers: {Authorization: 'Bearer ' + token}, cache: 'no-store', signal:AbortSignal.timeout(10000)});
  const value = await response.json();
  if (!response.ok) {
    const error = new Error(value.error || 'Connection unavailable'); error.status = response.status; throw error;
  }
  return value;
}
let followConversation = true;
$('messages').addEventListener('scroll', () => {
  const view = $('messages');
  followConversation = view.scrollHeight - view.scrollTop - view.clientHeight < 100;
});
$('notice').setAttribute('role', 'status');
function showConnectionNotice(state, text) {
  $('notice').dataset.connection = state;
  $('notice').textContent = text;
}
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
const screenshotDrafts = new Map();
let attachmentsEnabled = false, uploadingScreenshot = false;
const screenshotStrip = document.createElement('div'); screenshotStrip.id = 'screenshot-preview';
document.querySelector('.composer').before(screenshotStrip);
const screenshotPicker = document.createElement('input'); screenshotPicker.type = 'file'; screenshotPicker.accept = 'image/png,image/jpeg'; screenshotPicker.hidden = true;
const screenshotButton = document.createElement('button'); screenshotButton.type = 'button'; screenshotButton.id = 'attach-screenshot'; screenshotButton.setAttribute('aria-label', 'Attach screenshot'); screenshotButton.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l9-9M6 15l9-9"/></svg>'; screenshotButton.title = 'PNG/JPEG, 5 MiB. Uploaded to Harken server host only when you Send. File reference, not native attachment.';
$('prompt').before(screenshotButton, screenshotPicker);
screenshotButton.onclick = () => screenshotPicker.click();
function renderScreenshot() {
  screenshotStrip.replaceChildren();
  screenshotButton.disabled = !selected || !attachmentsEnabled || uploadingScreenshot || sending;
  const shot = screenshotDrafts.get(selected);
  if (!shot) return;
  const img = document.createElement('img'); img.src = shot.url; img.alt = 'Unsent screenshot preview';
  const label = document.createElement('span'); label.textContent = 'Screenshot: uploads to host on Send; CLI file reference. Refresh drops unsent images.';
  const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove'; remove.disabled = uploadingScreenshot || sending;
  remove.onclick = () => { URL.revokeObjectURL(shot.url); screenshotDrafts.delete(selected); composer(); };
  screenshotStrip.append(img, label, remove);
}
function addScreenshot(file) {
  if (!selected || !attachmentsEnabled || sending || uploadingScreenshot) { $('notice').textContent = 'Screenshot upload unavailable. Enable sending and install Pillow on the Harken server.'; return; }
  if (!['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) { $('notice').textContent = 'Use one PNG/JPEG up to 5 MiB (16 megapixels maximum).'; return; }
  if (screenshotDrafts.has(selected)) { $('notice').textContent = 'One screenshot per prompt. Remove the existing image first.'; return; }
  screenshotDrafts.set(selected, {file, url:URL.createObjectURL(file), upload_id:crypto.randomUUID()}); composer();
}
screenshotPicker.onchange = () => { if (screenshotPicker.files[0]) addScreenshot(screenshotPicker.files[0]); screenshotPicker.value = ''; };
$('prompt').addEventListener('paste', event => {
  const images = [...(event.clipboardData?.items || [])].filter(item => item.kind === 'file' && item.type.startsWith('image/'));
  if (!images.length) return;
  event.preventDefault(); if (images.length !== 1) { $('notice').textContent = 'Paste one screenshot at a time.'; return; }
  const file = images[0].getAsFile(); if (file) addScreenshot(file);
});
async function prepareScreenshot(id, generation, text) {
  const shot = screenshotDrafts.get(id);
  if (!shot) return [];
  if (text.trimStart().startsWith('/') || text.trimStart().startsWith('<')) throw new Error('Screenshots cannot accompany commands.');
  if (!shot.attachment_id) {
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(shot.file); });
    if (selected !== id || generation !== connectionGeneration) throw new Error('Thread or connection changed; nothing sent.');
    const payload = {thread:id, upload_id:shot.upload_id, mime:shot.file.type, data_base64:data};
    let result;
    if (desktop) result = await invoke('upload_attachment', {payload});
    else { const response = await mutationFetch('/api/attachments', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(30000)}); result = await response.json(); if (!response.ok) throw new Error(result.error || 'Screenshot rejected'); }
    if (result.attachment_id !== shot.upload_id) throw new Error('Invalid screenshot acknowledgement');
    shot.attachment_id = result.attachment_id;
  }
  if (selected !== id || generation !== connectionGeneration || $('prompt').value !== text || screenshotDrafts.get(id) !== shot) throw new Error('Draft, thread or connection changed; nothing sent.');
  return [shot.attachment_id];
}
const scope = () => desktop ? connectedTarget : location.host;
const storageKey = (kind, id) => 'harken.' + kind + '.' + scope() + '.' + id;
function saved(kind, id, fallback = null) {
  try { return JSON.parse(sessionStorage.getItem(storageKey(kind, id))) ?? fallback; } catch { return fallback; }
}
function save(kind, id, value) {
  try { sessionStorage.setItem(storageKey(kind, id), JSON.stringify(value)); } catch {}
}
// Local send failures are conversation notices, not delivery receipts or toasts.
// Keep them per endpoint/thread, including across refreshes in this tab.
const sendRejections = new Map();
const rejectionNode = document.createElement('section');
rejectionNode.id = 'send-rejections';
rejectionNode.setAttribute('role', 'log');
rejectionNode.setAttribute('aria-label', 'Not sent messages');
let rejectionViewKey = null, rejectionViewEntries = null;
function renderSendRejections() {
  const key = scope() + ':' + selected;
  if (!sendRejections.has(key)) {
    const stored = saved('sendRejections', selected, []);
    sendRejections.set(key, Array.isArray(stored) ? stored.filter(text => typeof text === 'string').slice(-10) : []);
  }
  const entries = selected ? sendRejections.get(key) : [];
  rejectionNode.hidden = !entries.length;
  if (key !== rejectionViewKey || entries !== rejectionViewEntries) {
    rejectionNode.replaceChildren();
    for (const text of entries) {
      const message = document.createElement('p'); message.className = 'send-rejection';
      message.textContent = text; rejectionNode.append(message);
    }
    rejectionViewKey = key; rejectionViewEntries = entries;
  }
  if (!rejectionNode.hidden && rejectionNode.parentElement !== $('messages')) $('messages').append(rejectionNode);
}
function showSendRejection(reason, id = selected) {
  const key = scope() + ':' + id;
  const stored = sendRejections.get(key) ?? saved('sendRejections', id, []);
  const entries = Array.isArray(stored) ? stored.filter(text => typeof text === 'string').slice(-10) : [];
  const text = 'Not sent: ' + reason + ' Draft preserved.';
  if (entries.at(-1) !== text) entries.push(text);
  sendRejections.set(key, entries.slice(-10));
  save('sendRejections', id, sendRejections.get(key));
  if (selected !== id) return;
  followConversation = true; composer();
  rejectionNode.lastElementChild?.scrollIntoView({block:'nearest'});
}
const reservedSkillNames = new Set(('clear compact cost context rename model exit quit help status config settings permissions permission allowed-tools add-dir agents mcp plugin plugins hooks init login logout ide terminal-setup vim sandbox resume fork rewind reset restore teleport remote-control remote-env export feedback bug doctor release-notes theme output-style memory plan fast voice tasks todos usage upgrade install-github-app install-slack-app keybindings keybindings-help desktop mobile').split(' '));
let allowedSkills = new Set();
const skillSettings = document.createElement('section');
skillSettings.setAttribute('aria-labelledby', 'skills-title');
skillSettings.innerHTML = '<h3 id="skills-title">Personal skills</h3><p id="skills-policy">Not connected.</p><p>Configure exact skill names in &lt;state-dir&gt;/config.json on the server, then restart it. The file must be private (mode 0600). No wildcards or built-in command overrides.</p><pre>{"allowed_skills": ["/pr", "/my-review"]}</pre><p>Skills run with the existing CLI session\'s tools and permissions and may modify files or call external services. Whitelisting is not action approval. Single-line arguments only; no queues or screenshots. Harken does not verify that a named skill is installed.</p>';
document.querySelector('.settings-body').append(skillSettings);
function updateAllowedSkills(value) {
  const valid = Array.isArray(value) && value.length <= 64 && value.every(name => typeof name === 'string' && name === name.trim() && name.length <= 81 && /^\/[A-Za-z0-9][A-Za-z0-9_-]*(?::[A-Za-z0-9][A-Za-z0-9_-]*)*$/.test(name) && !reservedSkillNames.has(name.slice(1).toLowerCase()));
  allowedSkills = new Set(valid ? value : []);
  $('skills-policy').textContent = allowedSkills.size ? 'Enabled by server: ' + [...allowedSkills].sort().join(', ') : 'No personal skills enabled by server.';
}
function validSkillInvocation(text) {
  const [name, ...arguments_] = text.split(' '), args = arguments_.join(' ');
  return text === text.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(text) && ![...text].some(c => [0x2028, 0x2029].includes(c.codePointAt(0))) && allowedSkills.has(name) && (!arguments_.length || Boolean(args && args === args.trim()));
}
let interruptEnabled = false, interruptBusy = false;
const interrupts = new Map();
function stopAgentMode() {
  return interruptEnabled && ['working','running'].includes(threads.find(t => t.id === selected)?.status) && !$('prompt').value.trim() && !screenshotDrafts.has(selected);
}
function canInterrupt() {
  const recent = interrupts.get(scope() + ':' + selected) || saved('interrupt', selected);
  return interruptEnabled && sendEnabled && !interruptBusy && !browserTokenUpdating && !sending && !uploadingScreenshot && !queueBusy && !switchingModel && statusReady.has(selected) && (!desktop || desktopConnected)
    && ['working','running'].includes(threads.find(t => t.id === selected)?.status) && (!recent || Date.now() - recent.startedAt >= 5000);
}
async function stopAgent() {
  if (!canInterrupt()) return;
  const id = selected, generation = connectionGeneration, key = scope() + ':' + id;
  const intent = {request_id:crypto.randomUUID(), startedAt:Date.now(), state:'unknown', detail:'Interrupt delivery unknown. No automatic retry.'};
  interrupts.set(key, intent); save('interrupt', id, intent);
  const q = queues.get(id);
  if (q) queues.set(id, {...q, paused:true, reason:'Stop agent requested; explicit Resume required'});
  stopHandsfree(); stopSpeech(false);
  interruptBusy = true; composer();
  let detail = 'Interrupt delivery unknown. Inspect the terminal; no automatic retry.';
  try {
    let data;
    if (desktop) data = await invoke('interrupt_agent', {thread:id, requestId:intent.request_id});
    else {
      const response = await mutationFetch('/api/interrupt', {method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'}, body:JSON.stringify({thread:id, request_id:intent.request_id}), signal:AbortSignal.timeout(20000)});
      data = await response.json(); if (!response.ok) throw new Error('Interrupt unconfirmed');
    }
    if (generation !== connectionGeneration) return;
    if (data.interrupt?.request_id !== intent.request_id || data.interrupt?.thread !== id) throw new Error('Invalid interrupt response');
    const record = {...intent, ...data.interrupt}; interrupts.set(key, record); save('interrupt', id, record);
    if (data.queue) queues.set(id, data.queue);
    detail = record.detail;
  } catch { /* One attempt only, even if the reply is lost. */ }
  finally {
    interruptBusy = false;
    if (generation === connectionGeneration) {
      const historyKey = scope() + ':' + id, history = visibleHistory.get(historyKey) || new Map();
      history.set('interrupt-' + intent.request_id, {id:'interrupt-' + intent.request_id,role:'system',kind:'command',text:detail}); visibleHistory.set(historyKey, history);
      if (selected === id) { composer(); void refresh(); }
    }
  }
}
let queueEnabled = false, queueBusy = false;
const queues = new Map();
let queueEditing = null;
const queuePanel = document.createElement('section'); queuePanel.id = 'prompt-queue'; queuePanel.hidden = true;
document.querySelector('.composer').before(queuePanel);
async function queueAction(action, extra = {}) {
  const id = selected, generation = connectionGeneration;
  if (!id || queueBusy || interruptBusy || !statusReady.has(id)) return;
  queueBusy = true;
  if (action === 'enqueue') save('enqueueUnknown', id, extra);
  try {
    const payload = {action, thread:id, ...extra};
    let data;
    if (desktop) data = await invoke('queue_action', {payload});
    else {
      const response = await mutationFetch('/api/queue', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(20000)});
      data = await response.json(); if (!response.ok) throw new Error(data.error);
    }
    if (generation !== connectionGeneration) return;
    queues.set(id, data.queue);
    if (action === 'enqueue') {
      rememberPrompt(id, extra.text);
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
  queuePanel.hidden = !queueEnabled || !q || (!q.items?.some(i => !['submitted','observed','acknowledged','closed-unresolved','discarded','removed'].includes(i.state)) && !saved('enqueueUnknown', selected));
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
    if (['submitted','observed','acknowledged','closed-unresolved','discarded','removed'].includes(item.state)) continue;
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
document.querySelector('.composer').before(clearPanel);
function cancelClear() { clearApproval = null; clearPanel.hidden = true; }
clearCancel.onclick = cancelClear;
// Enter in the composer only opens this panel; it never approves it.
clearPanel.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); }
  if (event.key === 'Escape') cancelClear();
});
clearConfirm.onclick = () => submitPrompt(true);
let sizedDraft = null, sizedWidth = null, sizedFont = null, sizedViewport = null;
function sizeDraft() {
  const input = $('prompt'), font = getComputedStyle(input).font;
  input.closest('.composer').classList.toggle('has-draft', Boolean(input.value));
  const viewportHeight = window.visualViewport?.height || innerHeight;
  if (!input.clientWidth || (sizedDraft === input.value && sizedWidth === input.clientWidth && sizedFont === font && sizedViewport === viewportHeight)) return;
  sizedDraft = input.value; sizedWidth = input.clientWidth; sizedFont = font; sizedViewport = viewportHeight;
  const container = input.closest('.composer');
  const measuring = document.createElement('canvas').getContext('2d');
  if (measuring) measuring.font = font;
  // Decide from the available single-row width, not the already-expanded width.
  const toolbar = input.closest('.composer-toolbar');
  const controlsWidth = [...toolbar.children].filter(node => node !== input && node.id !== 'recording-progress' && getComputedStyle(node).display !== 'none').reduce((total, node) => total + node.getBoundingClientRect().width + 4, 0);
  const singleWidth = Math.max(60, toolbar.clientWidth - controlsWidth - 16);
  const needsToolbar = input.value.includes('\n') || Boolean(input.value && measuring && measuring.measureText(input.value).width > singleWidth);
  container.classList.toggle('stacked-composer', needsToolbar);
  input.style.height = '40px';
  const maxHeight = Math.max(80, Math.min(260, Math.floor(viewportHeight * 0.35)));
  const height = input.value ? Math.max(40, Math.min(maxHeight, input.scrollHeight)) : 40;
  input.style.height = height + 'px';
  input.style.overflowY = input.scrollHeight > maxHeight && input.value ? 'auto' : 'hidden';
  input.closest('.composer').classList.toggle('expanded', height > 44);
}
window.addEventListener('resize', sizeDraft);
window.visualViewport?.addEventListener('resize', sizeDraft);
const resolveButton = document.createElement('button');
resolveButton.type = 'button'; resolveButton.textContent = 'Resolve delivery'; resolveButton.hidden = true;
const receiptDialog = document.createElement('dialog');
receiptDialog.setAttribute('aria-label', 'Resolve delivery');
receiptDialog.innerHTML = '<h2>Resolve delivery</h2><p>No prompt will be sent. Review the original draft and first saved user turn, including combined text.</p><h3>Original request</h3><pre id="receipt-original"></pre><h3>First receipt candidate</h3><select id="receipt-choice" aria-label="Receipt candidate"></select><pre id="receipt-candidate"></pre><label><input type="checkbox" id="receipt-confirm"> I explicitly confirm the selected user turn includes this request, including any combined text.</label><label>Reason (required)<input id="receipt-reason" maxlength="500"></label><p id="receipt-result" role="status"></p><button type="button" id="receipt-refresh">Refresh evidence</button><button type="button" id="receipt-received">Confirm received</button><button type="button" id="receipt-close-unresolved">Close without resending</button><button type="button" id="receipt-cancel" autofocus>Cancel</button>';
document.body.append(receiptDialog);
let receiptEvidence = null, receiptBusy = false;
function receiptControls() {
  $('receipt-received').disabled = receiptBusy || !receiptEvidence || !$('receipt-choice').value || !$('receipt-confirm').checked || !$('receipt-reason').value.trim();
  $('receipt-close-unresolved').disabled = receiptBusy || !receiptEvidence || !$('receipt-reason').value.trim();
}
receiptDialog.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
$('receipt-cancel').onclick = () => receiptDialog.close();
receiptDialog.addEventListener('close', () => { receiptEvidence = null; resolveButton.focus(); });
$('receipt-reason').oninput = receiptControls; $('receipt-confirm').onchange = receiptControls;
$('receipt-choice').onchange = () => {
  $('receipt-candidate').textContent = receiptEvidence?.candidates.find(c => c.uuid === $('receipt-choice').value)?.text || '';
  $('receipt-confirm').checked = false; receiptControls();
};
async function reviewReceipt() {
  const id = selected; receiptEvidence = null; receiptControls();
  $('receipt-original').textContent = ''; $('receipt-candidate').textContent = ''; $('receipt-choice').replaceChildren();
  $('receipt-confirm').checked = false; $('receipt-reason').value = ''; $('receipt-result').textContent = 'Loading current server evidence...';
  try {
    const result = await api('/api/reconciliation?thread=' + encodeURIComponent(id));
    if (!receiptDialog.open || selected !== id) return;
    receiptEvidence = result.evidence;
    $('receipt-original').textContent = receiptEvidence.text;
    const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Select a receipt to confirm'; $('receipt-choice').append(placeholder);
    for (const c of receiptEvidence.candidates) { const option = document.createElement('option'); option.value = c.uuid; option.textContent = c.uuid + (c.timestamp ? ' - ' + c.timestamp : ''); $('receipt-choice').append(option); }
    $('receipt-result').textContent = receiptEvidence.candidates.length ? 'Select and review the exact candidate. Receipt does not mean completion.' : 'No bounded ordinary user candidate. Closing does not assert receipt.';
  } catch (_) { $('receipt-result').textContent = 'Evidence unavailable or changed. Refresh to review again; nothing resent.'; }
  receiptControls();
}
resolveButton.onclick = () => { receiptDialog.showModal(); $('receipt-cancel').focus(); reviewReceipt(); };
$('receipt-refresh').onclick = reviewReceipt;
async function resolveReceipt(decision, event) {
  if (receiptBusy || !receiptEvidence || selected !== receiptEvidence.thread) return;
  const evidence = receiptEvidence;
  const payload = {thread:evidence.thread, request_id:evidence.request_id, evidence_token:evidence.evidence_token, decision, reason:$('receipt-reason').value};
  if (decision === 'received') { if (!$('receipt-confirm').checked || !$('receipt-choice').value) return; payload.candidate_uuid = $('receipt-choice').value; }
  if (!payload.reason.trim()) return;
  receiptBusy = true; receiptControls(); receiptEvidence = null;
  try {
    let result;
    if (desktop) result = await invoke('reconcile_submission', {payload});
    else { const response = await mutationFetch('/api/reconcile', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload)}); if (!response.ok) throw new Error('Rejected'); result = await response.json(); }
    const local = submissions.get(evidence.thread) || saved('submission', evidence.thread) || {};
    const record = {...local, text:evidence.text, ...result.submission}; submissions.set(evidence.thread, record); save('submission', evidence.thread, record);
    // Preserve the original draft. composer disarms unchanged manually resolved text.
    receiptDialog.close(); composer();
  } catch (_) { $('receipt-result').textContent = 'Resolution unconfirmed or stale. Inspect status and refresh evidence; never retry automatically.'; }
  finally { receiptBusy = false; receiptControls(); }
}
$('receipt-received').onclick = event => resolveReceipt('received', event);
$('receipt-close-unresolved').onclick = event => resolveReceipt('close-unresolved', event);
function composer() {
  if (clearApproval && (clearApproval.id !== selected || clearApproval.text !== $('prompt').value || clearApproval.generation !== connectionGeneration)) cancelClear();
  const thread = threads.find(t => t.id === selected);
  const record = submissions.get(selected) || saved('submission', selected);
  const pending = record && ['unknown', 'submitted'].includes(record.state);
  const available = sendEnabled && thread && (['idle', 'done'].includes(thread.status) || shouldQueue()) && (!pending || (record.state === 'submitted' && shouldQueue())) && !(['acknowledged', 'closed-unresolved'].includes(record?.state) && $('prompt').value === record?.text) && !saved('enqueueUnknown', selected) && !queueBusy && !sending && !interruptBusy && !browserTokenUpdating && statusReady.has(selected) && (!desktop || desktopConnected);
  // Drafting is local and must not depend on agent readiness or send consent.
  $('prompt').disabled = !thread;
  $('prompt').placeholder = '';
  sizeDraft();
  const stopMode = stopAgentMode();
  $('send-button').dataset.action = stopMode ? 'stop' : 'send';
  $('send-button').disabled = stopMode ? !canInterrupt() : !available || uploadingScreenshot || (!$('prompt').value.trim() && !screenshotDrafts.has(selected));
  const more = $('mobile-tools-trigger'), stopMenu = $('stop-agent');
  if (more && stopMenu) {
    const working = interruptEnabled && ['working','running'].includes(thread?.status);
    more.classList.toggle('agent-actions', working && !stopMode);
    stopMenu.hidden = !working; stopMenu.disabled = !canInterrupt();
  }
  renderScreenshot();
  $('send-warning').textContent = sendEnabled ? 'Coordinated LIVE mode: NOT fully safe. Herdr has no atomic expected-identity or empty-draft check. Commands: /cost, /context; /clear clears context; /compact compresses context and may take time. Only /compact requires separate confirmation; neither deletes saved history. No terminal approvals or automatic resend.' : 'Sending and model changes are disabled. No new agent or copied conversation.';
  $('send-warning').hidden = true;
  const reason = !thread ? 'Select a thread.'
    : !sendEnabled ? 'Start the Harken server with --enable-send. If it restarted, update the token in Settings > Connection.'
    : desktop && !desktopConnected ? 'Reconnect to the Harken server.'
    : browserTokenUpdating ? 'Updating connection token. No messages will be resent.'
    : sending ? 'Submitting your message... Do not resend.'
    : shouldQueue() ? 'Queue an ordinary prompt for a future idle turn. Paused queues require explicit Resume.'
    : pending ? (record.state === 'submitted' ? 'Sent to Herdr. Waiting for the message to appear in the session transcript...' : 'Delivery uncertain. Your draft is preserved. Inspect the original terminal; do not resend.')
    : !['idle', 'done'].includes(thread.status) ? 'Waiting for the session to become idle (currently ' + thread.status + ').'
    : !statusReady.has(selected) ? 'Waiting for submission-status verification. Check the connection notice above.'
    : !$('prompt').value.trim() ? 'Type a message.' : 'Ready to send.';
  $('send-button').title = stopMode ? 'Stop agent: pause queue and send one Escape. Work already done is not undone.' : reason;
  $('send-button').innerHTML = stopMode ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>' : controlIcon(sending || pending ? 'pending' : shouldQueue() ? 'queue' : 'send');
  $('send-button').setAttribute('aria-busy', String(sending || interruptBusy));
  renderQueue();
  $('delivery-status').dataset.state = sending ? 'sending' : pending ? record.state : !available && $('prompt').value.trim() ? 'blocked' : 'ready';
  const outgoing = $('outgoing-message');
  outgoing.hidden = !(record && ['unknown', 'submitted', 'rejected', 'acknowledged', 'closed-unresolved'].includes(record.state));
  $('outgoing-text').textContent = outgoing.hidden ? '' : record.text || '';
  const deliveryAge = record?.startedAt ? Date.now() - record.startedAt : Infinity;
  $('delivery-status').textContent = record?.state === 'submitted' ? (deliveryAge < 20000 ? 'Submitted. Waiting for session confirmation.' : 'Delivery could not be matched to the transcript. It may already have arrived. Do not resend; check the terminal.')
    : record?.state === 'unknown' ? (sending ? 'Sending...' : 'Delivery not confirmed. Do not resend; check the terminal.')
    : record?.state === 'rejected' ? 'Not sent: ' + record.detail
    : record?.state === 'acknowledged' ? 'Receipt explicitly acknowledged by you. Not proof of completion. Queue paused; Resume manually.'
    : record?.state === 'closed-unresolved' ? 'Closed without resending. Receipt remains unproven. Queue paused; Resume manually.' : '';
  resolveButton.hidden = true; // Receipt uncertainty expires automatically; no review workflow.
  resolveButton.disabled = !thread || !['idle', 'done'].includes(thread.status);
  outgoing.append(resolveButton);
  $('send-button').setAttribute('aria-label', stopMode ? (interruptBusy ? 'Interrupting agent' : 'Stop agent') : sending ? 'Sending' : available ? 'Send' : pending ? 'Pending: ' + reason : reason);
  // The transient message lives in the timeline and survives conversation redraws.
  if (outgoing.parentElement !== $('messages')) $('messages').append(outgoing);
  renderSendRejections();
  updateActivity();
  if (followConversation) requestAnimationFrame(() => { if (followConversation) $('messages').scrollTop = $('messages').scrollHeight; });
}
function explainBlockedSend() {
  composer();
  showSendRejection($('send-button').title);
}
const promptHistories = new Map(), historyCursors = new Map();
let recallingHistory = false;
function promptHistory(id) {
  if (!promptHistories.has(id)) {
    const entries = saved('promptHistory', id, []);
    promptHistories.set(id, Array.isArray(entries) ? entries.filter(text => typeof text === 'string').slice(-10) : []);
  }
  return promptHistories.get(id);
}
function rememberPrompt(id, text) {
  if (!text?.trim()) return;
  const entries = promptHistory(id);
  if (entries.at(-1) !== text) entries.push(text);
  promptHistories.set(id, entries.slice(-10));
  save('promptHistory', id, promptHistories.get(id)); historyCursors.delete(id);
}
$('prompt').addEventListener('keydown', event => {
  if (!selected || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !['ArrowUp','ArrowDown'].includes(event.key) || document.querySelector('dialog[open]') || !$('model-popup').hidden) return;
  const input = $('prompt');
  if (input.selectionStart !== input.selectionEnd) return;
  const entries = promptHistory(selected); if (!entries.length) return;
  let cursor = historyCursors.get(selected);
  // Only enter history from an empty draft or at the first/last text boundary.
  if (event.key === 'ArrowUp' && input.value.includes('\n') && input.selectionStart !== 0) return;
  if (event.key === 'ArrowDown' && input.value.includes('\n') && input.selectionEnd !== input.value.length) return;
  if (!cursor && event.key === 'ArrowDown') return;
  if (!cursor) cursor = {index:entries.length, draft:input.value};
  const next = Math.max(0, Math.min(entries.length, cursor.index + (event.key === 'ArrowUp' ? -1 : 1)));
  event.preventDefault();
  cursor.index = next;
  input.value = next === entries.length ? cursor.draft : entries[next];
  if (next === entries.length) historyCursors.delete(selected); else historyCursors.set(selected, cursor);
  recallingHistory = true;
  input.dispatchEvent(new Event('input', {bubbles:true}));
  recallingHistory = false;
  input.setSelectionRange(event.key === 'ArrowUp' ? 0 : input.value.length, event.key === 'ArrowUp' ? 0 : input.value.length);
});
function restoreDraft() {
  historyCursors.delete(selected);
  $('prompt').value = drafts.get(selected) ?? saved('draft', selected, '');
  composer();
}
$('prompt').addEventListener('input', () => {
  if (!recallingHistory) historyCursors.delete(selected);
  cancelClear();
  if (selected) { drafts.set(selected, $('prompt').value); save('draft', selected, $('prompt').value); }
  composer();
});
$('send-button').onclick = () => stopAgentMode() ? stopAgent() : submitPrompt(false);
function validRename(text) {
  if (!text.startsWith('/rename ')) return false;
  const name = text.slice(8);
  return Boolean(name && name === name.trim() && new TextEncoder().encode(name).length <= 120 && !/[\x00-\x1f\x7f-\x9f]/.test(name));
}
function promptRejection(text, queued) {
  if (new TextEncoder().encode(text).length > 32768) return 'The prompt exceeds the 32 KiB limit. Shorten it and try again.';
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) return 'The prompt contains unsupported control characters. Remove them and try again.';
  if (text.trimStart().startsWith('<')) return 'Prompts starting with "<" are blocked as command-like input. Start with plain text instead.';
  if (!text.trimStart().startsWith('/')) return null;
  if (!['/cost', '/context', '/clear', '/compact'].includes(text) && !validRename(text) && !validSkillInvocation(text)) {
    const command = /^\/[A-Za-z0-9][A-Za-z0-9_:-]{0,79}(?=\s|$)/.exec(text.trimStart())?.[0];
    return (command ? command + ' is not supported here, or its syntax is invalid.' : 'This slash command is not supported by Harken.') + ' Supported: /cost, /context, /clear, /compact (requires confirmation), and /rename <name> (single line, up to 120 bytes).' + (allowedSkills.size ? ' Enabled personal skills: ' + [...allowedSkills].sort().join(', ') + ' (single-line arguments only).' : '') + ' Run other commands in the original CLI, or whitelist a personal skill in the server config.json (see Settings).';
  }
  return queued ? 'Commands cannot be queued. Wait until the session is idle and the prompt queue is empty, or run the command in the original CLI.' : null;
}
async function submitPrompt(confirmedAction = false) {
  if (stopAgentMode()) return; // Enter/voice/confirmation never doubles as agent Stop.
  if ($('send-button').disabled) { cancelClear(); explainBlockedSend(); return; }
  const id = selected, generation = connectionGeneration, originalText = $('prompt').value;
  const rejection = promptRejection(originalText, shouldQueue());
  if (rejection) { cancelClear(); showSendRejection(rejection); return; }
  let attachmentIds = [];
  if (screenshotDrafts.has(id)) {
    uploadingScreenshot = true; composer();
    try { attachmentIds = await prepareScreenshot(id, generation, originalText); }
    catch (error) { showSendRejection(error.message || 'Screenshot upload failed; nothing sent.', id); return; }
    finally { uploadingScreenshot = false; composer(); }
  }
  const text = originalText || (attachmentIds.length ? 'Please inspect this screenshot.' : '');
  if (shouldQueue()) {
    await queueAction('enqueue', {item_id:crypto.randomUUID(), text, ...(attachmentIds.length ? {attachment_ids:attachmentIds} : {})});
    if (!saved('enqueueUnknown', id) && attachmentIds.length) { URL.revokeObjectURL(screenshotDrafts.get(id).url); screenshotDrafts.delete(id); composer(); }
    return;
  }
  if (text === '/compact') {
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
  const request = {thread: id, request_id: crypto.randomUUID(), text, ...(attachmentIds.length ? {attachment_ids:attachmentIds} : {})};
  if (attachmentIds.length) { URL.revokeObjectURL(screenshotDrafts.get(id).url); screenshotDrafts.delete(id); }
  if (voiceSendTracking?.thread === id && voiceSendTracking.requestId === null) voiceSendTracking.requestId = request.request_id;
  if (confirmedAction) request[text === '/compact' ? 'confirmed_compact' : 'confirmed_clear'] = true;
  rememberPrompt(id, text);
  const intent = {state:'unknown', text, startedAt:Date.now(), request_id:request.request_id, detail:'Sending; outcome not yet known. Do not resend.'};
  submissions.set(id, intent); save('submission', id, intent);
  drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
  followConversation = true;
  sending = true; composer();
  $('messages').scrollTop = $('messages').scrollHeight;
  try {
    let data;
    if (desktop) data = await invoke('send_prompt', {thread:id, requestId:request.request_id, text, ...(attachmentIds.length ? {attachmentIds} : {}), ...(confirmedAction ? (text === '/compact' ? {confirmedCompact:true} : {confirmedClear:true}) : {})});
    else {
      const response = await mutationFetch('/api/send', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(request), signal:AbortSignal.timeout(20000)});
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
const modelCatalogs = new Map(), modelChanges = new Map();
let switchingModel = false;
async function loadModelCatalog() {
  const id = selected, generation = connectionGeneration;
  if (!id) return;
  $('picker-status').textContent = 'Loading configured CLI models...';
  try {
    const data = await api('/api/models?thread=' + encodeURIComponent(id));
    if (selected !== id || generation !== connectionGeneration) return;
    modelCatalogs.set(id, data); updatePicker();
  } catch { if (selected === id) $('picker-status').textContent = 'Model catalog unavailable. Restart the updated server, or configure the CLI model picker.'; }
}
async function selectModel(model) {
  const id = selected, generation = connectionGeneration;
  const thread = threads.find(t => t.id === id);
  if (switchingModel || interruptBusy || !sendEnabled || !thread || !['idle','done'].includes(thread.status)) return;
  const request = {thread:id, model, request_id:crypto.randomUUID()};
  switchingModel = true; modelChanges.set(id, {model, state:'Requesting model change...'}); updatePicker();
  try {
    let data;
    if (desktop) data = await invoke('model_select', {thread:id, requestId:request.request_id, model});
    else {
      const response = await mutationFetch('/api/model', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(request), signal:AbortSignal.timeout(20000)});
      data = await response.json(); if (!response.ok) throw new Error(data.error || 'Model change not confirmed');
    }
    if (generation !== connectionGeneration) return;
    modelChanges.set(id, {model, state:data.submission?.state === 'rejected' ? 'Rejected: ' + data.submission.detail : 'Requested; awaiting session confirmation (not resent).'});
    if (data.submission) { submissions.set(id, data.submission); save('submission', id, data.submission); }
  } catch { if (generation === connectionGeneration) modelChanges.set(id, {model, state:'Delivery unconfirmed. No automatic retry.'}); }
  finally { switchingModel = false; if (selected === id) updatePicker(); }
}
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
  const providerIcon = $('model-trigger').querySelector('svg');
  if (providerIcon.dataset.providerIcon !== (active === 'claude' ? 'claude' : 'generic')) {
    providerIcon.outerHTML = active === 'claude' ? claudeProviderIcon : controlIcon('model').replace('<svg ', '<svg data-provider-icon="generic" ');
  }
  const provider = inspectedProvider || active || 'claude';
  const retained = retainedModelWhileProviderLocked(active ? {
    driverKind: active, enabled: false, isAvailable: true, models: [],
  } : null, thread?.model);
  const selectedChange = modelChanges.get(thread?.id);
  const configuredChoice = modelCatalogs.get(thread?.id)?.options?.find(entry => entry.model === thread?.model);
  $('model-cli-label').textContent = active === 'claude' ? '' : providerNames[active] || 'CLI';
  const modelFont = getComputedStyle($('model-label')).font;
  const measure = document.createElement('canvas').getContext('2d');
  if (measure) {
    measure.font = modelFont;
    const names = [retained?.name || 'Model unknown', ...(modelCatalogs.get(thread?.id)?.options || []).map(entry => entry.label || entry.model)];
    const width = Math.ceil(Math.max(...names.map(name => measure.measureText(name).width)) + measure.measureText(active === 'claude' ? '' : providerNames[active] || 'CLI').width) + 82;
    document.querySelector('.composer').style.setProperty('--model-picker-width', Math.max(180, width) + 'px');
  }
  $('model-label').textContent = selectedChange ? selectedChange.model + ' (requested)' : thread ? (configuredChoice?.label || retained?.name || 'Model unknown') : 'Select a thread';
  $('model-trigger').setAttribute('aria-label', 'Provider and model');
  $('model-trigger').title = thread ? (providerNames[active] || 'Unknown CLI') + ' / ' + ($('model-label').textContent) + ' / attached session' : 'Inspect providers and models';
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
  const catalog = modelCatalogs.get(thread?.id);
  const entries = catalog?.options || [];
  if (provider === active && entries.length) {
    results.replaceChildren();
    const matches = entries.filter(entry => [entry.model, entry.label, entry.description, providerNames[provider]].filter(Boolean).join(' ').toLowerCase().includes(query));
    for (const entry of matches) {
      const choice = document.createElement('button'); choice.type = 'button'; choice.className = 'model-option model-choice';
      choice.disabled = switchingModel || !sendEnabled || !['idle','done'].includes(thread.status);
      const name = document.createElement('strong'); name.textContent = entry.label || entry.model;
      const description = document.createElement('small'); description.textContent = entry.description || entry.model;
      choice.append(name, description); choice.onclick = () => selectModel(entry.model); results.append(choice);
    }
    if (!matches.length) { const empty = document.createElement('div'); empty.textContent = 'No matching models'; results.append(empty); }
  }
  const change = modelChanges.get(thread?.id);
  if (change) {
    $('picker-status').textContent = change.model + ': ' + change.state;
    return;
  }
  if (catalog && provider === active) {
    $('picker-status').textContent = (catalog.notice || 'Configured CLI model choices.') + (sendEnabled ? ' Select a model while the session is idle.' : ' Enable sending to change models.');
    return;
  }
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
  void loadModelCatalog();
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
const copyStatus = document.createElement('div'); copyStatus.id = 'copy-status'; copyStatus.setAttribute('role', 'status'); copyStatus.setAttribute('aria-live', 'polite'); copyStatus.hidden = true; document.body.append(copyStatus);
let copyStatusTimer;
function showCopyStatus(text) {
  copyStatus.textContent = text === 'Copied' ? 'Copied to clipboard' : text;
  copyStatus.hidden = false;
  clearTimeout(copyStatusTimer);
  copyStatusTimer = setTimeout(() => { copyStatus.hidden = true; copyStatus.textContent = ''; }, 3000);
}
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
  sizeDraft();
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
// MRU is tab-local and endpoint-scoped; visiting a thread, not polling or
// highlighting it, changes recency. Frozen candidates never retarget by number.
const recentThreads = new Map();
function visitThread(id) {
  const key = scope(), recent = recentThreads.get(key) || [];
  recentThreads.set(key, [id, ...recent.filter(item => item !== id)].slice(0, 200));
}
function selectThread(id) {
  if (!threads.some(thread => thread.id === id)) return false;
  setMobileSidebar(false, mobileSidebar.matches);
  stopHandsfree(); stopSpeech(false); cancelClear();
  if (selected && selected !== id) visitThread(selected);
  selected = id; visitThread(id); followConversation = true;
  restoreDraft(); inspectedProvider = null; closePicker();
  try { localStorage.setItem('harken.selectedThread', selected); } catch {}
  previous = ''; $('messages').replaceChildren(); navigation(); void refresh();
  $('prompt').focus({preventScroll:true});
  return true;
}
const recentDialog = document.createElement('dialog'); recentDialog.id = 'recent-threads';
recentDialog.setAttribute('aria-labelledby', 'recent-title');
recentDialog.innerHTML = '<div class="settings-header"><h2 id="recent-title">Recent threads</h2><button type="button" id="recent-close" aria-label="Cancel recent thread switch">Cancel</button></div><div class="thread-switcher-body"><div id="recent-results" role="listbox" aria-label="Recently visited threads" tabindex="0"></div><p id="recent-status" role="status">Release the modifier to switch. Escape cancels.</p></div>';
document.body.append(recentDialog);
let recentCycle = null, recentReturnFocus = null;
function renderRecentThreads() {
  const view = $('recent-results'); view.replaceChildren();
  recentCycle.items.forEach((thread, index) => {
    const option = document.createElement('div'); option.id = 'recent-option-' + index;
    option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === recentCycle.index));
    option.dataset.threadId = thread.id;
    const name = document.createElement('div'); name.textContent = thread.title;
    const detail = document.createElement('small'); detail.textContent = thread.project + ' / ' + thread.server;
    option.append(name, detail); option.onclick = () => { recentCycle.index = index; finishRecentThreads(true); }; view.append(option);
  });
  const active = $('recent-option-' + recentCycle.index);
  view.setAttribute('aria-activedescendant', active.id); active.scrollIntoView({block:'nearest'});
}
function cycleRecentThreads(direction, modifier) {
  if (!recentCycle) {
    if (document.querySelector('dialog[open]') || !clearPanel.hidden || !$('model-popup').hidden) return false;
    const live = new Map(threads.map(thread => [thread.id, thread]));
    const ids = [...new Set([selected, ...(recentThreads.get(scope()) || [])])].filter(id => live.has(id));
    if (ids.length < 2) return false;
    recentReturnFocus = document.activeElement;
    $('recent-status').textContent = 'Release the modifier to switch. Escape cancels.';
    recentCycle = {scope:scope(), generation:connectionGeneration, modifier, items:ids.map(id => ({...live.get(id)})), index:0};
    recentDialog.showModal();
  }
  recentCycle.index = (recentCycle.index + direction + recentCycle.items.length) % recentCycle.items.length;
  renderRecentThreads(); $('recent-results').focus(); return true;
}
function finishRecentThreads(commit) {
  if (!recentCycle) return;
  const cycle = recentCycle, candidate = cycle.items[cycle.index];
  if (commit && (cycle.scope !== scope() || cycle.generation !== connectionGeneration || !threads.some(thread => thread.id === candidate.id))) {
    $('recent-status').textContent = 'Thread no longer available. Escape to cancel and reopen the list.';
    recentCycle.modifier = null; return;
  }
  recentCycle = null; recentDialog.close();
  if (commit) selectThread(candidate.id);
  else if (recentReturnFocus?.isConnected) recentReturnFocus.focus({preventScroll:true});
}
$('recent-close').onclick = () => finishRecentThreads(false);
recentDialog.addEventListener('cancel', event => { event.preventDefault(); finishRecentThreads(false); });
recentDialog.addEventListener('close', () => { recentCycle = null; });
window.addEventListener('blur', () => finishRecentThreads(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) finishRecentThreads(false); });
window.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  const desktopChord = desktop && event.key === 'Tab' && event.ctrlKey && !event.metaKey && !event.altKey;
  const alternateChord = event.altKey && !event.ctrlKey && !event.metaKey && (event.code === 'KeyQ' || event.key.toLowerCase() === 'q');
  if (recentCycle) {
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); finishRecentThreads(false); }
    else if ((desktopChord && recentCycle.modifier === 'Control') || (alternateChord && recentCycle.modifier === 'Alt')) { event.preventDefault(); cycleRecentThreads(event.shiftKey ? -1 : 1, recentCycle.modifier); }
    else if (['ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); cycleRecentThreads(event.key === 'ArrowDown' ? 1 : -1, recentCycle.modifier); }
    else if (event.key === 'Enter') { event.preventDefault(); if (!event.repeat) finishRecentThreads(true); }
    else if (event.key === 'Tab') event.preventDefault();
    return;
  }
  if (!desktopChord && !alternateChord) return;
  if (cycleRecentThreads(event.shiftKey ? -1 : 1, desktopChord ? 'Control' : 'Alt')) { event.preventDefault(); event.stopImmediatePropagation(); }
}, true);
window.addEventListener('keyup', event => {
  if (recentCycle && event.key === recentCycle.modifier) { event.preventDefault(); event.stopImmediatePropagation(); finishRecentThreads(true); }
}, true);
const threadSwitcher = $('thread-switcher');
const threadSearch = $('thread-switcher-search');
let threadSnapshot = [], threadMatches = [], threadCursor = 0, threadReturnFocus = null;
$('thread-switcher-trigger').innerHTML = controlIcon('search');
function openThreadSwitcher() {
  if (threadSwitcher.open || document.querySelector('dialog[open]') || !clearPanel.hidden) return;
  threadReturnFocus = document.activeElement;
  closePicker();
  // Snapshot the rendered, grouped and filtered sidebar, never the API array order.
  threadSnapshot = [...$('projects').querySelectorAll('button.thread')].flatMap(button => {
    const thread = threads.find(item => item.id === button.dataset.threadId);
    return thread ? [{...thread, number: button.dataset.threadNumber}] : [];
  });
  threadSearch.value = ''; threadCursor = 0;
  renderThreadMatches();
  threadSwitcher.showModal();
  $('thread-switcher-trigger').setAttribute('aria-expanded', 'true');
  threadSearch.focus();
}
function highlightThreadMatch() {
  const options = [...$('thread-switcher-results').children];
  options.forEach((option, index) => option.setAttribute('aria-selected', String(index === threadCursor)));
  const active = options[threadCursor];
  if (active) { threadSearch.setAttribute('aria-activedescendant', active.id); active.scrollIntoView({block:'nearest'}); }
  else threadSearch.removeAttribute('aria-activedescendant');
}
function chooseThreadMatch(index) {
  const candidate = threadMatches[index];
  if (!candidate) return;
  // Polls may replace buttons or remove identities. Never reinterpret a frozen number.
  const live = threads.find(thread => thread.id === candidate.id);
  const button = [...$('projects').querySelectorAll('button.thread')].find(item => item.dataset.threadId === candidate.id);
  if (!live || !button) {
    $('thread-switcher-status').textContent = 'Thread no longer available. Close and reopen to refresh the list.';
    return;
  }
  threadSwitcher.close();
  button.click();
}
function renderThreadMatches() {
  const query = threadSearch.value.trim().toLowerCase();
  const numeric = /^[0-9]+$/.test(query);
  threadMatches = threadSnapshot.filter(thread => numeric
    ? Number(query) === Number(thread.number)
    : (thread.title + ' ' + thread.project + ' ' + thread.server).toLowerCase().includes(query));
  threadCursor = 0;
  const results = $('thread-switcher-results'); results.replaceChildren();
  threadMatches.forEach((thread, index) => {
    const option = document.createElement('div'); option.id = 'thread-match-' + index;
    option.setAttribute('role', 'option'); option.dataset.threadId = thread.id;
    const number = document.createElement('span'); number.className = 'thread-number'; number.textContent = thread.number;
    const info = document.createElement('div');
    const title = document.createElement('div'); title.textContent = thread.title;
    const detail = document.createElement('small'); detail.textContent = thread.project + ' / ' + thread.server + ' / ' + thread.cli + ' / ' + thread.status;
    info.append(title, detail); option.append(number, info);
    option.onclick = () => chooseThreadMatch(index); results.append(option);
  });
  $('thread-switcher-status').textContent = threadMatches.length ? threadMatches.length + ' matching threads' : 'No matching threads.';
  highlightThreadMatch();
}
$('thread-switcher-trigger').onclick = openThreadSwitcher;
$('thread-switcher-close').onclick = () => threadSwitcher.close();
threadSearch.addEventListener('input', renderThreadMatches);
threadSwitcher.addEventListener('close', () => {
  $('thread-switcher-trigger').setAttribute('aria-expanded', 'false');
  if (threadReturnFocus?.isConnected && document.activeElement !== $('prompt')) threadReturnFocus.focus();
});
threadSwitcher.addEventListener('click', event => {
  if (event.target !== threadSwitcher) return;
  const rect = threadSwitcher.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) threadSwitcher.close();
});
// Capture before other Escape handlers: canceling the picker must not stop hands-free.
window.addEventListener('keydown', event => {
  if (!threadSwitcher.open) return;
  event.stopImmediatePropagation();
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') { event.preventDefault(); threadSwitcher.close(); }
  else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    if (threadMatches.length) threadCursor = (threadCursor + (event.key === 'ArrowDown' ? 1 : -1) + threadMatches.length) % threadMatches.length;
    highlightThreadMatch();
  } else if (event.key === 'Enter') { event.preventDefault(); if (!event.repeat) chooseThreadMatch(threadCursor); }
}, true);
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const modPressed = event => isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
document.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (modPressed(event) && !event.altKey && event.key.toLowerCase() === 'k' && (event.shiftKey || desktop)) {
    if (document.querySelector('dialog[open]') || !clearPanel.hidden) return;
    event.preventDefault(); if (!event.repeat) openThreadSwitcher(); return;
  }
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
  const numberedThreadShortcut = (modPressed(event) && !event.altKey) || (event.altKey && !event.ctrlKey && !event.metaKey);
  if (numberedThreadShortcut && !event.shiftKey && /^[1-9]$/.test(event.key) && $('model-popup').hidden && !settingsDialog.open && !receiptDialog.open) {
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
      if (!event.repeat && !stopAgentMode()) {
        if ($('send-button').disabled) explainBlockedSend();
        else void submitPrompt(false);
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
sidebar.id = 'thread-sidebar';
const mobileSidebar = matchMedia('(max-width: 650px)');
const sidebarToggle = document.createElement('button');
sidebarToggle.id = 'sidebar-toggle'; sidebarToggle.type = 'button'; sidebarToggle.textContent = 'Threads';
sidebarToggle.setAttribute('aria-controls', sidebar.id);
const sidebarClose = document.createElement('button');
sidebarClose.id = 'sidebar-close'; sidebarClose.type = 'button'; sidebarClose.textContent = 'Close threads';
sidebar.querySelector('header').append(sidebarClose);
const sidebarBackdrop = document.createElement('button');
sidebarBackdrop.id = 'sidebar-backdrop'; sidebarBackdrop.type = 'button'; sidebarBackdrop.setAttribute('aria-label', 'Close threads');
document.body.append(sidebarBackdrop);
document.querySelector('.top').prepend(sidebarToggle);
function setMobileSidebar(open, restoreFocus = false) {
  document.body.classList.toggle('sidebar-open', open && mobileSidebar.matches);
  sidebarToggle.setAttribute('aria-expanded', String(open && mobileSidebar.matches));
  sidebar.inert = mobileSidebar.matches && !open;
  document.querySelector('main').inert = mobileSidebar.matches && open;
  if (open && mobileSidebar.matches) sidebarClose.focus();
  else if (restoreFocus) sidebarToggle.focus();
}
sidebarToggle.onclick = () => setMobileSidebar(true);
sidebarClose.onclick = sidebarBackdrop.onclick = () => setMobileSidebar(false, true);
document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.body.classList.contains('sidebar-open')) setMobileSidebar(false, true); });
mobileSidebar.addEventListener('change', () => setMobileSidebar(false));
setMobileSidebar(false);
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
// Order is local to a connected endpoint; retain absent IDs for returning sessions.
const visibleHistory = new Map();
let orderScope = null, threadOrder = [], orderInteraction = null;
function orderedThreads() {
  const currentScope = scope();
  if (currentScope !== orderScope) {
    orderScope = currentScope;
    try {
      const value = JSON.parse(localStorage.getItem('harken.threadOrder.' + currentScope));
      threadOrder = Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))] : [];
    } catch { threadOrder = []; }
  }
  const known = new Set(threadOrder);
  for (const thread of threads) if (!known.has(thread.id)) { threadOrder.push(thread.id); known.add(thread.id); }
  try { localStorage.setItem('harken.threadOrder.' + currentScope, JSON.stringify(threadOrder)); } catch {}
  const live = new Map(threads.map(thread => [thread.id, thread]));
  return threadOrder.flatMap(id => live.has(id) ? [live.get(id)] : []);
}
function visibleThreadIds() {
  const query = $('search').value.toLowerCase();
  return orderedThreads().filter(t => (cliFilter === 'all' || t.cli === cliFilter) && (t.project + t.title).toLowerCase().includes(query)).map(t => t.id);
}
function finishOrderInteraction(restoreFocus = true) {
  const interaction = orderInteraction;
  orderInteraction = null;
  interaction?.popup?.remove();
  navigation();
  if (restoreFocus && interaction) {
    const row = [...$('projects').children].find(row => row.dataset.threadId === interaction.id);
    row?.querySelector('.thread-actions')?.focus();
  }
}
function moveThread(interaction, target) {
  const visible = visibleThreadIds();
  // Never reinterpret positions after a filter, connection, selection or identity change.
  if (scope() !== interaction.scope || selected !== interaction.selected ||
      JSON.stringify(visible) !== JSON.stringify(interaction.ids) || !visible.includes(target)) return false;
  const from = visible.indexOf(interaction.id), to = visible.indexOf(target);
  if (from < 0 || from === to) return false;
  visible.splice(to, 0, visible.splice(from, 1)[0]);
  const slots = new Set(visible); let index = 0;
  threadOrder = threadOrder.map(id => slots.has(id) ? visible[index++] : id);
  try { localStorage.setItem('harken.threadOrder.' + scope(), JSON.stringify(threadOrder)); } catch {}
  return true;
}
function threadOrderControls(row, thread) {
  const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'thread-drag';
  handle.innerHTML = '<svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true"><circle cx="4" cy="4" r="1"/><circle cx="8" cy="4" r="1"/><circle cx="4" cy="9" r="1"/><circle cx="8" cy="9" r="1"/><circle cx="4" cy="14" r="1"/><circle cx="8" cy="14" r="1"/></svg>'; handle.title = 'Drag to reorder'; handle.setAttribute('aria-label', 'Drag to reorder ' + thread.title);
  const menu = document.createElement('button'); menu.type = 'button'; menu.className = 'thread-actions';
  menu.textContent = '...'; menu.setAttribute('aria-label', 'Reorder ' + thread.title); menu.setAttribute('aria-haspopup', 'menu'); menu.setAttribute('aria-expanded', 'false');
  const snapshot = () => ({id:thread.id, ids:visibleThreadIds(), scope:scope(), selected});
  menu.onclick = () => {
    if (orderInteraction) { finishOrderInteraction(); return; }
    const interaction = snapshot(); orderInteraction = interaction;
    const popup = document.createElement('div'); popup.className = 'thread-order-menu'; popup.setAttribute('role', 'menu');
    interaction.popup = popup; menu.setAttribute('aria-expanded', 'true');
    for (const [label, delta] of [['Move up', -1], ['Move down', 1]]) {
      const action = document.createElement('button'); action.type = 'button'; action.textContent = label; action.setAttribute('role', 'menuitem');
      const target = interaction.ids[interaction.ids.indexOf(thread.id) + delta]; action.disabled = !target;
      action.onclick = () => { moveThread(interaction, target); finishOrderInteraction(); };
      popup.append(action);
    }
    document.body.append(popup);
    const rect = menu.getBoundingClientRect();
    popup.style.left = Math.max(8, Math.min(innerWidth - 148, rect.right - 140)) + 'px';
    popup.style.top = Math.max(8, Math.min(innerHeight - 100, rect.bottom)) + 'px';
    popup.querySelector('button:not(:disabled)')?.focus();
  };
  handle.onpointerdown = event => {
    if (event.button !== 0 || orderInteraction) return;
    orderInteraction = {...snapshot(), pointer:event.pointerId, x:event.clientX, y:event.clientY, dragging:false};
    handle.setPointerCapture(event.pointerId); event.preventDefault();
  };
  handle.onpointermove = event => {
    const interaction = orderInteraction;
    if (interaction?.pointer !== event.pointerId) return;
    if (Math.hypot(event.clientX - interaction.x, event.clientY - interaction.y) < 6 && !interaction.dragging) return;
    interaction.dragging = true;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.thread-row');
    interaction.target = target?.dataset.threadId;
    for (const item of $('projects').children) item.classList.toggle('order-target', item === target);
    const nav = $('projects'), rect = nav.getBoundingClientRect();
    if (event.clientY < rect.top + 24) nav.scrollTop -= 12;
    if (event.clientY > rect.bottom - 24) nav.scrollTop += 12;
  };
  handle.onpointerup = event => {
    const interaction = orderInteraction;
    if (interaction?.pointer !== event.pointerId) return;
    if (interaction.dragging) moveThread(interaction, interaction.target);
    finishOrderInteraction(false);
  };
  handle.onpointercancel = handle.onlostpointercapture = event => {
    if (orderInteraction?.pointer === event.pointerId) finishOrderInteraction(false);
  };
  row.append(handle); row.append(menu);
}
document.addEventListener('keydown', event => {
  if (!orderInteraction) return;
  if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); finishOrderInteraction(); }
  else if (event.key === 'Tab' && orderInteraction.popup) finishOrderInteraction();
  else if (['ArrowDown', 'ArrowUp'].includes(event.key) && orderInteraction.popup) {
    event.preventDefault();
    const actions = [...orderInteraction.popup.querySelectorAll('button:not(:disabled)')];
    actions[(actions.indexOf(document.activeElement) + 1) % actions.length]?.focus();
  }
}, true);
document.addEventListener('pointerdown', event => {
  if (orderInteraction?.popup && !orderInteraction.popup.contains(event.target) && !event.target.closest('.thread-actions')) finishOrderInteraction(false);
});
function navigation() {
  if (orderInteraction && scope() === orderInteraction.scope) return;
  if (orderInteraction) { orderInteraction.popup?.remove(); orderInteraction = null; }
  const nav = $('projects'); nav.replaceChildren();
  const query = $('search').value.toLowerCase();
  const groups = new Map();
  for (const thread of orderedThreads()) {
    if (cliFilter !== 'all' && thread.cli !== cliFilter) continue;
    if (!(thread.project + thread.title).toLowerCase().includes(query)) continue;
    const key = thread.id; // Flat view: preserve discovery order, one row per thread.
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(thread);
  }
  $('count').textContent = groups.size;
  $('filter-status').textContent = cliFilter === 'codex'
    ? 'Codex adapter not implemented yet. No Codex sessions are exposed.'
    : groups.size ? '' : 'No matching threads.';
  updatePicker();
  let threadNumber = 0;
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
    heading.title = items[0].server + ' / ' + items[0].project;
    for (const thread of items) {
      const button = document.createElement('button'); button.className = 'thread' + (selected === thread.id ? ' active' : '');
      button.setAttribute('aria-pressed', String(selected === thread.id));
      const label = document.createElement('div'); label.className = 'thread-title';
      const projectLabel = document.createElement('span'); projectLabel.className = 'thread-project'; projectLabel.textContent = projectName;
      const threadLabel = document.createElement('span'); threadLabel.textContent = thread.title;
      label.append(projectLabel, document.createTextNode(' '), threadLabel);
      const state = document.createElement('small'); state.className = 'thread-state'; state.textContent = thread.status;
      const knownStatus = ['idle', 'done', 'working', 'running', 'blocked'].includes(thread.status) ? thread.status : 'unknown';
      state.dataset.status = knownStatus;
      threadNumber++;
      const number = document.createElement('span'); number.className = 'thread-number'; number.textContent = String(threadNumber);
      number.setAttribute('aria-hidden', 'true');
      button.dataset.threadNumber = String(threadNumber);
      button.dataset.threadId = thread.id;
      button.title = threadNumber + '. ' + thread.title + ' / ' + thread.status + ' / ' + thread.server + (threadNumber <= 9 ? ' / Ctrl+' + threadNumber + ' (Alt fallback)' : '');
      badge.title = projectName + ' / ' + thread.server;
      button.append(number, badge, label, state); button.onclick = () => selectThread(thread.id);
      const row = document.createElement('div'); row.className = 'thread-row'; row.dataset.threadId = thread.id;
      row.append(button); threadOrderControls(row, thread);
      nav.append(row);
    }
  }
}
async function refresh() {
  if (busy || browserTokenUpdating || (desktop && !desktopConnected)) return;
  busy = true;
  try {
    await checkCompatibility();
    const listing = await api('/api/threads');
    const previousThreads = new Map(threads.map(t => [t.id, t]));
    threads = listing.threads.map(t => ({...t, model: previousThreads.get(t.id)?.model || t.model, model_notice: previousThreads.get(t.id)?.model_notice || t.model_notice}));
    sendEnabled = listing.send_enabled === true;
    updateAllowedSkills(listing.allowed_skills);
    queueEnabled = listing.queue_enabled === true;
    interruptEnabled = listing.interrupt_enabled === true;
    attachmentsEnabled = listing.attachments_enabled === true;
    composer();
    navigation();
    const id = selected;
    const thread = threads.find(t => t.id === id);
    if (id && !thread) {
      $('messages').replaceChildren(); previous = '';
      delete $('notice').dataset.connection;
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
          if (['observed', 'context-clear-requested', 'context-changed', 'context-cleared'].includes(record.state) && local?.request_id === record.request_id && local?.text !== undefined && (drafts.get(id) ?? saved('draft', id, '')) === local.text) {
            drafts.set(id, ''); save('draft', id, ''); $('prompt').value = '';
          }
        } else if (local && ['unknown', 'submitted'].includes(local.state) && (!local.startedAt || Date.now() - local.startedAt >= 30000)) {
          // A pre-dispatch failure may never create a journal row. Do not let
          // stale browser-only intent block a fresh/cleared session forever.
          const discarded = {...local, state:'discarded', detail:'Local delivery notification expired; server has no pending request. Not resent.'};
          submissions.set(id, discarded); save('submission', id, discarded);
        }
        // A later ordinary prompt must not hide completion of an earlier clear.
        // Older servers may expose the event only as the latest submission.
        const clearRecord = result.context_clear || (['context-clear-requested','context-changed','context-cleared'].includes(result.submission?.state) ? result.submission : null);
        if (clearRecord?.request_id && ['context-clear-requested','context-changed','context-cleared'].includes(clearRecord.state)) {
          const clearState = clearRecord.state === 'context-cleared' ? 'context-changed' : clearRecord.state; // Legacy servers overstated SID-only evidence.
          const clearEvent = {id:'clear-event-' + clearRecord.request_id, role:'system', kind:'command', command:'/clear', state:clearState,
            text:clearState === 'context-changed' ? 'Conversation changed after clear request. Harken history retained; reset completion not independently verified.' : 'Context clear requested. Harken history retained; completion not yet confirmed.'};
          const key = scope() + ':' + id;
          const history = visibleHistory.get(key) || new Map();
          const previousClear = history.get(clearEvent.id);
          if (previousClear?.state !== 'context-changed' || clearEvent.state === 'context-changed') history.set(clearEvent.id, clearEvent);
          visibleHistory.set(key, history);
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
          // POST ticks maintain client presence; the Harken server also drains all resumed queues. GET never dispatches.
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
      $('notice').textContent = '';
      const messages = data.messages.map(normalizeTranscriptMessage);
      observeReadback(id, thread.status, messages);
      const historyKey = scope() + ':' + id;
      const history = visibleHistory.get(historyKey) || new Map();
      for (const message of messages) history.set(message.id, message);
      // Repair already-viewed raw envelopes even if the current transcript
      // window no longer contains them after a context clear.
      for (const [key, message] of history) history.set(key, normalizeTranscriptMessage(message));
      // Retain already viewed messages across context clears, not Claude context.
      while (history.size > 200) history.delete(history.keys().next().value);
      visibleHistory.set(historyKey, history);
      const displayedMessages = displayTranscriptMessages([...history.values()]);
      const signature = JSON.stringify(displayedMessages);
      if (signature !== previous) {
        const view = $('messages');
        const shouldFollow = !previous || followConversation;
        const oldScrollTop = view.scrollTop;
        view.replaceChildren();
        for (const message of displayedMessages) {
          if (message.kind === 'command') {
            const event = document.createElement('div'); event.className = 'command-event'; event.textContent = message.text;
            if (message.command === '/clear' && ['context-clear-requested','context-changed','context-cleared'].includes(message.state)) { event.dataset.state = message.state; event.setAttribute('role', 'status'); }
            view.append(event); continue;
          }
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
    if ($('notice').dataset.connection) { $('notice').textContent = ''; delete $('notice').dataset.connection; }
    $('connection').textContent = sendEnabled ? 'Connected / coordinated LIVE' : 'Connected / read only';
    for (const badge of document.querySelectorAll('.badge')) badge.textContent = sendEnabled ? 'Coordinated LIVE' : 'Read only';
  } catch (error) {
    if (handsfree) stopHandsfree();
    if (selected && queueEnabled && !queues.get(selected)?.continue_when_disconnected) save('queueDisconnected', selected, true);
    sendEnabled = false; queueEnabled = false; interruptEnabled = false; attachmentsEnabled = false;
    updateAllowedSkills([]);
    statusReady.clear(); composer();
    if (desktop && !desktopConnected) return;
    const failure = String(error.message || error);
    if (desktop && (failure.includes('Harken server rejected the token.') || failure.startsWith('SSH exited.'))) {
      desktopConnected = false;
      $('connection').textContent = 'Reconnect required';
      showConnectionNotice('error', failure + ' Reconnect using the desktop connection form.');
      return;
    }
    const tokenRejected = !desktop && error.status === 401;
    $('connection').textContent = tokenRejected ? 'Token rejected' : 'Disconnected / retrying';
    if (tokenRejected) {
      showConnectionNotice('rejected', 'Server rejected the connection token. Paste the current server token to reconnect in this tab.');
      offerTokenUpdate();
    } else if (compatibilityError) {
      showConnectionNotice('error', compatibilityError);
    } else if (error.status) {
      showConnectionNotice('error', 'Server request failed - retrying... ' + failure);
    } else {
      showConnectionNotice('lost', 'Connection lost - retrying... Your draft is preserved.');
    }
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
$('cli-filter').addEventListener('change', () => {
  cliFilter = $('cli-filter').value;
  navigation();
});
$('search').addEventListener('input', navigation);
window.addEventListener('focus', refresh);
function clearConnectionView() {
  finishRecentThreads(false);
  compatibilityChecked = false; compatibilityError = '';
  updateAllowedSkills([]); interruptEnabled = false;
  $('about-server').textContent = 'Server: not connected';
  $('about-compatibility').textContent = '';
  stopHandsfree(); stopSpeech(false); dictProviders = []; $('dict-provider').replaceChildren(); updateSpeechEngine();
  if (nativeProvider) fillDictationProviders([], false); // on-device dictation needs no server
  for (const shot of screenshotDrafts.values()) URL.revokeObjectURL(shot.url);
  screenshotDrafts.clear(); attachmentsEnabled = false;
  threads = []; selected = null; previous = ''; sendEnabled = false; statusReady.clear(); submissions.clear(); drafts.clear(); $('prompt').value = ''; composer();
  navigation(); $('messages').replaceChildren();
  $('title').textContent = 'Select a thread'; $('project').textContent = 'WORKSPACE';
}
if (desktop) {
  try { $('ssh-target').value = localStorage.getItem('harken.sshTarget') || ''; } catch {}
  $('desktop-connect').hidden = false;
  $('connection').textContent = 'Not connected';
  $('desktop-connect').addEventListener('submit', async event => {
    event.preventDefault();
    desktopConnected = false; connectionGeneration++; clearConnectionView();
    $('connect-button').disabled = true; $('disconnect-button').disabled = true;
    $('connection').textContent = 'Verifying SSH and Harken server...';
    const secret = $('server-token').value;
    $('server-token').value = '';
    try {
      const target = $('ssh-target').value.trim();
      await desktopInfoReady;
      if (desktopVersionError) throw new Error(desktopVersionError);
      await invoke('connect', {target, token: secret});
      connectedTarget = target;
      try { localStorage.setItem('harken.sshTarget', target); } catch {}
      desktopConnected = true; $('notice').textContent = 'Connected to existing Harken server.';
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
$('voice-settings').append(dictationPanel);
function openVoiceSettings() {
  dictationPanel.open = true;
  openSettings();
}
const dictMic = document.createElement('button');
dictMic.id = 'dict-record'; dictMic.type = 'button';
$('send-button').before(dictMic);
const dictNotice = document.createElement('div');
dictNotice.id = 'dict-notice';
// Keep detailed status with the Voice controls in Settings.
// The composer uses voice-feedback for action feedback.
dictMic.before(dictNotice);
const dictMicGlyph = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg>';
const recordingProgress = document.createElement('div');
recordingProgress.id = 'recording-progress'; recordingProgress.hidden = true;
recordingProgress.setAttribute('role', 'status');
const recordingClock = document.createElement('span'); recordingClock.textContent = '0:00';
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
  document.querySelector('.composer').classList.remove('is-recording');
  sizeDraft();
}
let dictTarget = null, dictAbort = null;
const captureReview = document.createElement('section'); captureReview.id = 'capture-review';
const captureTitle = document.createElement('h4'); captureTitle.textContent = 'Last recording / capture diagnostics';
const captureAudio = document.createElement('audio'); captureAudio.controls = true; captureAudio.preload = 'metadata';
captureAudio.setAttribute('aria-label', 'Play last microphone recording');
const captureDetails = document.createElement('pre'); captureDetails.textContent = 'No recording yet. Audio stays in this tab; playback makes no transcription request.';
captureReview.append(captureTitle, captureAudio, captureDetails); dictationPanel.append(captureReview);
let captureUrl = null, captureMetadata = null;
function clearCaptureReview() {
  captureAudio.pause(); captureAudio.removeAttribute('src'); captureAudio.load();
  if (captureUrl) URL.revokeObjectURL(captureUrl);
  captureUrl = null; captureMetadata = null;
  captureDetails.textContent = 'No retained recording. Playback makes no transcription request.';
}
function updateCaptureReview(clip, duration) {
  if (captureUrl) URL.revokeObjectURL(captureUrl);
  captureUrl = URL.createObjectURL(clip); captureAudio.src = captureUrl;
  captureDetails.textContent = JSON.stringify({...captureMetadata, format:clip.type, bytes:clip.size, duration_seconds:Math.round(duration * 10) / 10}, null, 2);
}
captureAudio.addEventListener('play', () => {
  // Playback must never be transcribed by an active hands-free microphone.
  if (handsfree) stopHandsfree(); else { dictDeleted++; dictStop(); }
  stopSpeech(false);
});
let dictClip = null, dictRecorder = null, dictStream = null, dictPending = false, dictTimer = null, dictStarting = false, dictDeleted = 0, dictCancelled = false;
let dictProviders = [];
// Hands-free listens continuously, so it is limited to local providers plus any provider the server explicitly
// marks as allowed for it (the configured voice gateway). OpenAI and Deepgram stay manual-only.
function handsfreeProvider(p) { return p?.local === true || p?.handsfree === true; }
function dictProvider() { return dictProviders.find(p => p.id === $('dict-provider').value); }
// A retained clip belongs to the recorder that made it: a Mac-recorded clip lives in the Rust process and
// can go to the on-device model or (as WAV) to a server provider, but a browser clip cannot be handed to
// the on-device model.
function clipMatchesProvider() {
  return !dictClip || !dictProvider()?.native || Boolean(dictClip.native);
}
function dropIncompatibleClip() {
  if (clipMatchesProvider()) return false;
  const wasNative = Boolean(dictClip.native);
  dictDeleted++; dictAbort?.abort(); dictClip = null; clearCaptureReview(); $('dict-results').replaceChildren();
  if (desktop && wasNative) void invoke('native_stt_discard').catch(() => {});
  $('dict-status').textContent = 'Provider changed: the previous recording was discarded because it cannot be sent to this provider. Record again.';
  return true;
}
function dictState() {
  const local = dictProvider()?.local === true;
  const onDevice = dictProvider()?.native === true;
  const hasCost = dictProvider()?.has_cost !== false;
  $('dict-transcribe').textContent = hasCost ? 'Transcribe (1 paid call)' : 'Transcribe (1 local run)';
  $('dict-compare').textContent = hasCost ? 'Compare hints off/on (2 paid calls)' : 'Compare hints off/on (2 local runs)';
  $('dict-consent-label').textContent = onDevice ? 'Audio is recorded and transcribed on this Mac only. It is never sent anywhere and never saved to disk. Stop transcribes once and appends to the original draft, never Send.' : local ? 'For this tab, allow recordings and optional vocabulary to the Harken server host / VDI for local processing. Stop transcribes once and appends to the original draft, never Send.' : 'For this selected cloud provider, allow audio and optional vocabulary upload. Stop (including the 60-second limit) makes one billed transcription call and appends to the original draft, never Send.';
  $('dict-privacy').textContent = onDevice ? 'On-device processing: Mac microphone and a local Whisper model. Audio never goes to a server or the cloud, and there is no service charge. The text is added to the selected thread\'s draft, so a thread must be selected.' : local ? 'Local CPU processing: no service charge, no cloud audio upload. Audio travels to the Harken server host / VDI through your localhost connection.' : 'Cloud processing: provider pricing and retention policies apply. Stop or the 60-second limit makes one billed request after consent.';
  // Cancellation stays available during startup/transcription and while the
  // hands-free loop is between recordings. Never disable the only visible Stop.
  $('dict-record').disabled = false;
  const recording = Boolean(dictRecorder);
  const cancellable = handsfree || dictStarting || dictPending;
  const label = dictCancelled && (dictStarting || dictPending) ? 'Voice stopped; finishing cancellation' : handsfree ? 'Stop hands-free' : dictStarting ? 'Cancel microphone startup' : dictPending ? 'Cancel transcription' : recording ? 'Stop recording and transcribe' : 'Start dictation';
  dictMic.setAttribute('aria-label', label);
  dictMic.title = label + ' (Ctrl/Cmd+Shift+D)' + (recording ? '; Escape discards' : '');
  dictMic.setAttribute('aria-busy', String(dictStarting || dictPending));
  dictMic.classList.toggle('recording', recording);
  dictMic.innerHTML = cancellable || recording ? '<span class="dict-stop" aria-hidden="true"></span>' : dictMicGlyph;
  for (const id of ['dict-transcribe', 'dict-compare']) $(id).disabled = dictPending || !dictClip || Boolean(dictRecorder) || !$('dict-provider').value || !clipMatchesProvider();
  $('dict-provider').disabled = dictPending || dictStarting || Boolean(dictRecorder);
  $('dict-delete').disabled = false;
}
// Hands-free pause detection, fed one microphone level (RMS, 0..1) every ~50 ms by either recorder.
function vadStep(rms, native = false) {
  const now = Date.now();
  const elapsed = Math.min(150, Math.max(0, now - vadSampleAt)); vadSampleAt = now;
  let threshold, speech;
  if (native) {
    // Laptop microphones sit at a steady room-noise level (RMS ~0.01-0.02) that the browser path's fixed floor
    // read as speech forever, so a pause was never found. Track the noise floor as a lower envelope (falls
    // fast, rises slowly) and call it speech only when the level stays well above that floor for two readings.
    if (vadFrames++ === 0) vadNoise = Math.min(0.02, rms); // the first reading may already be speech: never seed the floor above room-noise level
    vadNoise = rms < vadNoise ? vadNoise * 0.9 + rms * 0.1 : Math.min(0.02, vadNoise * 1.002);
    threshold = Math.max(0.012, Math.min(0.06, vadNoise * 3));
    vadHot = rms > threshold ? vadHot + 1 : 0;
    speech = vadHot >= 2;
    if (speech) { vadVoice += elapsed; vadLast = now; }
  } else {
    threshold = Math.max(0.008, Math.min(0.025, vadNoise * 2));
    speech = rms > threshold;
    if (speech) { vadVoice += elapsed; vadLast = now; }
    else if (rms < threshold * 0.7) vadNoise = vadNoise * 0.98 + rms * 0.02;
  }
  const heard = vadVoice >= 100;
  voiceState(speech ? 'Hearing speech' : heard ? 'Waiting for pause / ' + Math.min(1.2, (now - vadLast) / 1000).toFixed(1) + 's' : 'Listening / no speech detected yet');
  recordingProgress.title = (speech ? 'Hearing speech' : heard ? 'Waiting for pause' : 'Listening') + ' (level ' + rms.toFixed(3) + ', speech threshold ' + threshold.toFixed(3) + ')';
  if (heard && now - vadLast >= 1200) dictStop();
  if (selected !== voiceThread) stopHandsfree();
}
function dictStop() {
  stopInputMeter();
  if (dictRecorder?.state === 'recording') dictRecorder.stop();
  dictStream?.getTracks().forEach(t => t.stop());
  clearInterval(dictTimer);
}
$('dict-provider').onchange = () => { if (handsfree) stopHandsfree(); dropIncompatibleClip(); dictState(); };
$('dict-delete').onclick = () => {
  if (handsfree) stopHandsfree();
  dictDeleted++; dictAbort?.abort(); dictStop(); dictClip = null; clearCaptureReview(); $('dict-results').replaceChildren();
  if (desktop) void invoke('native_stt_discard').catch(() => {});
  $('dict-status').textContent = 'Audio and results deleted from this tab.'; dictState();
};
$('dict-record').onclick = () => {
  if (handsfree) { stopHandsfree(); voiceResult('Hands-free OFF. Draft preserved.'); return; }
  if (dictPending || dictStarting) {
    dictCancelled = true;
    dictDeleted++; dictAbort?.abort(); dictStop(); dictClip = null; dictState();
    $('dict-status').textContent = 'Voice capture/transcription canceled. Draft preserved.'; return;
  }
  return startDictation();
};
// On-device dictation (macOS app): the Rust side records from the Mac microphone and runs a local
// Whisper model. The webview never touches the microphone, so no audio leaves this Mac.
async function startNativeDictation() {
  dictCancelled = false; dictStarting = true; dictState();
  const revision = dictDeleted;
  try {
    captureAudio.pause();
    await invoke('native_stt_discard');
    $('dict-status').textContent = 'Starting microphone...';
    await invoke('native_stt_start');
    if (revision !== dictDeleted) { await invoke('native_stt_discard'); return; }
    dictClip = null; clearCaptureReview(); $('dict-results').replaceChildren();
    const started = Date.now();
    const finish = async () => {
      stopInputMeter(); clearInterval(dictTimer); dictRecorder = null;
      try {
        if (revision !== dictDeleted) { await invoke('native_stt_discard'); return; }
        const info = await invoke('native_stt_stop');
        if (revision !== dictDeleted) { await invoke('native_stt_discard'); return; }
        if (handsfree && vadVoice < 100) { await invoke('native_stt_discard'); dictClip = null; setTimeout(() => resumeHandsfree(voiceEpoch), 0); return; }
        if (!(info.seconds > 0.3)) { $('dict-status').textContent = 'Recording empty; record again.'; return; }
        dictClip = {native: true, type: 'native', size: 0};
        captureDetails.textContent = JSON.stringify({source: 'Mac microphone (native recorder)', seconds: Math.round(info.seconds * 10) / 10, input_rate: info.input_rate, device: info.device, peak_level: Math.round(info.peak * 1000) / 1000}, null, 2);
        $('dict-status').textContent = dictProvider()?.native ? 'Recorded on this Mac. Transcribing on-device...' : 'Recorded on this Mac. Sending to the Harken server...';
        dictState();
        void dictTranscribe(false, true);
      } catch (error) { $('dict-status').textContent = String(error.message || error || 'Recording failed.'); }
      finally { dictState(); }
    };
    const recorder = {state: 'recording', stop() { if (recorder.state === 'recording') { recorder.state = 'inactive'; void finish(); } }};
    dictRecorder = recorder;
    recordingClock.textContent = '0:00'; recordingProgress.hidden = false;
    document.querySelector('.composer').classList.add('is-recording');
    $('dict-status').textContent = 'Microphone recording / 0s';
    let polling = false;
    dictTimer = setInterval(async () => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      recordingClock.textContent = '' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      $('dict-status').textContent = 'Microphone recording / ' + seconds + 's (60s limit)';
      if (seconds >= 60) dictStop();
      // Hands-free: the Rust recorder reports the live input level so pauses can end the phrase.
      if (handsfree && !polling) {
        polling = true;
        try {
          const rms = Number(await invoke('native_stt_level')) || 0;
          if (handsfree && dictRecorder === recorder && revision === dictDeleted) vadStep(rms, true);
        } catch { /* a missed level reading just counts as no new speech */ }
        finally { polling = false; }
      }
    }, 50);
  } catch (error) {
    dictRecorder = null; stopInputMeter();
    $('dict-status').textContent = String(error.message || error || 'Microphone unavailable.');
  } finally { dictStarting = false; dictState(); }
}
async function startDictation() {
  if (dictPending || dictStarting) return;
  if (dictRecorder) { dictStop(); return; }
  if (!dictProvider()?.configured) {
    openVoiceSettings();
    $('dict-status').textContent = 'Choose a configured dictation provider first.';
    $('dict-provider').focus(); return;
  }
  if (!selected || $('prompt').disabled) { $('dict-status').textContent = 'Select an editable thread draft before recording.'; return; }
  dictTarget = selected;
  if (dictProvider()?.native || nativeRecorder) return startNativeDictation();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    $('dict-status').textContent = 'Recording unavailable: this browser/WebView needs a secure context, MediaRecorder and getUserMedia. Check microphone permissions or use a supported localhost browser.'; return;
  }
  dictCancelled = false; dictStarting = true; dictState();
  const revision = dictDeleted;
  try {
    captureAudio.pause();
    dictStream = await navigator.mediaDevices.getUserMedia({audio:true});
    const settings = dictStream.getAudioTracks?.()[0]?.getSettings?.() || {};
    captureMetadata = {sample_rate:settings.sampleRate ?? 'not reported', channels:settings.channelCount ?? 'not reported', echo_cancellation:settings.echoCancellation ?? 'not reported', noise_suppression:settings.noiseSuppression ?? 'not reported', auto_gain_control:settings.autoGainControl ?? 'not reported'};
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
      if (dictClip) { updateCaptureReview(dictClip, (Date.now() - started) / 1000); void dictTranscribe(false, true); }
    };
    recorder.onerror = () => { dictDeleted++; dictStop(); dictClip = null; $('dict-status').textContent = 'Recording failed. Record again.'; };
    recorder.start(250);
    recordingClock.textContent = '0:00'; recordingMeter.value = 0;
    recordingProgress.hidden = false;
    document.querySelector('.composer').classList.add('is-recording');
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
      recordingClock.textContent = '' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      if (audioAnalyser && audioSamples) {
        audioAnalyser.getByteTimeDomainData(audioSamples);
        const rms = Math.sqrt(audioSamples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / audioSamples.length);
        recordingMeter.value = Math.min(1, rms * 5);
        if (handsfree) vadStep(rms);
      }
      $('dict-status').textContent = 'Microphone recording / ' + seconds + 's (60s limit)';
      if (seconds >= 60) dictStop();
    }, 50);
  } catch {
    dictStream?.getTracks().forEach(t => t.stop()); dictRecorder = null;
    if (handsfree) stopHandsfree();
    $('dict-status').textContent = 'Microphone unavailable: check permission/device, HTTPS or localhost, and supported recording formats.';
  } finally { dictStarting = false; dictState(); }
}
// Settings may close without ending capture. Escape discards, never transcribes.
window.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape' && (dictStarting || dictRecorder || dictPending)) {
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
  if (!clipMatchesProvider()) { dropIncompatibleClip(); dictState(); return; }
  const clip = dictClip, provider = $('dict-provider').value, vocabulary = $('dict-vocab').value;
  const revision = dictDeleted, target = dictTarget, loopEpoch = voiceEpoch, loopCapture = handsfree;
  if (new TextEncoder().encode(vocabulary).length > 1000 || vocabulary.trim().split(/\s+/).filter(Boolean).length > 80) {
    $('dict-status').textContent = 'Vocabulary exceeds 1000 bytes / 80 words.'; return;
  }
  const controller = new AbortController(); dictAbort = controller;
  const timeout = setTimeout(() => controller.abort(), 110000);
  dictCancelled = false; dictPending = true; dictState(); if (loopCapture) voiceState('Transcribing');
  const contexts = compare ? [false, true] : [$('dict-context').checked];
  const unit = dictProvider()?.has_cost === false ? 'local runs (no service charge)' : 'paid calls';
  const progressStarted = Date.now();
  let comparisonPass = 1;
  const showProgress = () => {
    if (revision !== dictDeleted || controller.signal.aborted) return;
    const elapsed = Math.floor((Date.now() - progressStarted) / 1000);
    $('dict-status').textContent = (compare ? 'Comparing ' + comparisonPass + '/2' : 'Transcribing') + ' / ' + elapsed + 's / ' + (dictProvider()?.local ? 'Local CPU processing' : 'Waiting for speech provider') + (elapsed >= 10 ? '. Still working; no partial transcript available yet.' : '');
  };
  showProgress();
  const progressTimer = setInterval(showProgress, 1000);
  try {
    let audio_base64 = '', mime = clip.type;
    const onDevice = dictProvider()?.native === true;
    if (clip.native && !onDevice) {
      // Recorded natively but transcribed by a server provider: hand the Rust-held audio over as 16 kHz WAV.
      const wav = await invoke('native_stt_wav');
      audio_base64 = wav.audio_base64; mime = wav.mime;
    } else if (!clip.native) {
      const bytes = new Uint8Array(await clip.arrayBuffer()); let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      audio_base64 = btoa(binary);
    }
    for (const context of contexts) {
      comparisonPass = contexts.indexOf(context) + 1; showProgress();
      // Delete/Stop invalidates late native replies; IPC cannot cancel a POST
      // already processing. Never start a comparison's second call after discard.
      if (revision !== dictDeleted || controller.signal.aborted) return;
      const payload = {provider, audio_base64, mime, vocabulary:context ? vocabulary : '', context};
      let result;
      if (clip.native && onDevice) result = await invoke('native_stt_transcribe', {vocabulary: context ? vocabulary : ''});
      else if (desktop) result = await invoke('dictation_transcribe', {payload});
      else {
        const response = await mutationFetch('/api/dictation', {method:'POST', signal:controller.signal, headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload)});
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
        if (normalizeVoiceCommand(result.text) === 'submit message') voiceResult('Heard "submit message" in ordinary dictation mode: NOT sent. Enable Start hands-free to use voice commands.');
        $('prompt').value += ($('prompt').value ? '\n' : '') + result.text;
        $('prompt').dispatchEvent(new Event('input', {bubbles:true}));
      } else if (autoAppend) openVoiceSettings();
    }
    $('dict-status').textContent = autoAppend && selected === target ? 'Transcript added to draft. Not sent.' : 'Results ready for review. Nothing sent.';
  } catch (error) { if (revision === dictDeleted) { if (loopCapture) stopHandsfree(); $('dict-status').textContent = String(error.message || 'Transcription failed; no retry.'); openVoiceSettings(); } }
  finally { clearInterval(progressTimer); clearTimeout(timeout); dictAbort = null; dictPending = false; dictState(); if (loopCapture) setTimeout(() => resumeHandsfree(loopEpoch), 0); }
}
$('dict-transcribe').onclick = () => dictTranscribe(false);
$('dict-compare').onclick = () => dictTranscribe(true);
// Microphone picker (macOS app). Automatic follows the system's default input. A Bluetooth headset microphone
// (AirPods) needs a few seconds to come up the first time; hands-free keeps it open so only that first start waits.
async function loadMicDevices() {
  const select = $('mic-device'), label = $('mic-device-label');
  if (!select || !desktop || !nativeRecorder) { if (label) label.hidden = true; return; }
  try {
    const info = await invoke('native_stt_devices');
    let saved = ''; try { saved = localStorage.getItem('harken.micDevice') || ''; } catch {}
    select.replaceChildren();
    const auto = document.createElement('option'); auto.value = '';
    auto.textContent = 'System default (' + (info.default || 'none') + ')';
    select.append(auto);
    for (const name of info.devices || []) { const option = document.createElement('option'); option.value = name; option.textContent = name; select.append(option); }
    const wanted = saved && (info.devices || []).includes(saved) ? saved : '';
    select.value = wanted;
    if ((info.selected || '') !== wanted) await invoke('native_stt_set_device', {name: wanted || null});
    label.hidden = false;
    const hint = $('mic-hint'); hint.hidden = !(info.default_is_bluetooth && !wanted);
    hint.textContent = hint.hidden ? '' : ' Bluetooth microphone: the first recording can take a few seconds to start; hands-free keeps it open. Choose another microphone for a quicker start.';
  } catch { label.hidden = true; }
}
async function loadNativeProvider() {
  nativeProvider = null; nativeRecorder = false;
  if (!desktop) return;
  void loadNativeVoices(); // system voices (Enhanced/Premium included); listing is slow, so never awaited here
  try {
    const status = await invoke('native_stt_status');
    // Open the microphone ahead of time (paused, not capturing) so pressing record starts instantly.
    nativeRecorder = status.recorder === true;
    if (nativeRecorder) { void loadMicDevices(); void invoke('native_stt_prepare').catch(() => {}); } // listing inputs takes seconds: never hold up the provider list
    nativeProvider = {id: 'mac', configured: Boolean(status.available), model: status.model || 'Whisper / model missing', vocabulary: true, local: true, native: true, has_cost: false, notice: status.reason || '', models_dir: status.models_dir || ''};
  } catch { nativeProvider = null; nativeRecorder = false; }
}
function fillDictationProviders(serverProviders, serverFailed) {
  $('dict-provider').replaceChildren();
  dictProviders = [...(nativeProvider ? [nativeProvider] : []), ...serverProviders];
  for (const p of dictProviders) {
    const option = document.createElement('option'); option.value = p.id;
    option.textContent = p.native ? 'mac (on-device) / ' + p.model + (p.configured ? ' / nothing leaves this Mac' : ' (add a Whisper model)')
      : (p.name || p.id) + ' / ' + p.model + (p.local ? ' / no service charge' : ' / paid') + (p.configured ? '' : ' (host setup missing)');
    option.disabled = !p.configured;
    $('dict-provider').append(option);
  }
  const configured = dictProviders.find(p => p.configured && p.native) || dictProviders.find(p => p.configured && p.local) || dictProviders.find(p => p.configured);
  updateSpeechEngine();
  $('dict-provider').value = configured?.id || ''; const dropped = dropIncompatibleClip(); dictState();
  if (dropped) return;
  if (nativeProvider && !nativeProvider.configured) $('dict-status').textContent = nativeProvider.notice + (nativeProvider.models_dir ? ' Directory: ' + nativeProvider.models_dir : '');
  else if (serverFailed && !configured) $('dict-status').textContent = 'Dictation provider configuration unavailable; check Harken server authentication.';
}
async function loadDictationProviders() {
  const generation = connectionGeneration;
  await loadNativeProvider();
  let serverProviders = [], failed = false;
  try {
    const data = await api('/api/dictation/providers');
    if (generation !== connectionGeneration) return;
    serverProviders = Array.isArray(data.providers) ? data.providers : [];
  } catch { failed = true; }
  fillDictationProviders(serverProviders, failed);
}
void loadDictationProviders();
// Opt-in voice loop shared by browser and native WebView. Every async continuation is bound to an epoch/thread.
let handsfree = false, voiceEpoch = 0, voiceThread = null, speechEpoch = 0, speaking = false;
let vadVoice = 0, vadLast = 0, vadNoise = 0.004, vadSampleAt = 0, vadFrames = 0, vadHot = 0;
const voiceControls = document.createElement('div'); voiceControls.className = 'dictation-controls';
voiceControls.innerHTML = '<button id="handsfree" type="button" aria-pressed="false">Start hands-free</button><button id="speech-stop" type="button">Stop readback</button><label><input id="auto-read" type="checkbox"> Auto-read new responses (this page, local voice)</label><label id="mic-device-label" hidden>Microphone <select id="mic-device"></select><small id="mic-hint" hidden></small></label><label>Read-back voice <select id="speech-engine"><option value="local">This device (local voice)</option><option value="gateway" disabled>Voice gateway (cloud: reply text is sent)</option></select></label><label id="speech-voice-label">Voice <select id="speech-voice"></select></label><button id="voice-sample" type="button">Play sample</button><span id="voice-state" role="status">Stopped</span>';
dictationPanel.append(voiceControls);
dictMic.after($('handsfree'));
$('handsfree').after($('speech-stop'));
$('mic-device').onchange = async () => {
  const name = $('mic-device').value;
  try { await invoke('native_stt_set_device', {name: name || null}); try { localStorage.setItem('harken.micDevice', name); } catch {} $('dict-status').textContent = name ? 'Microphone set to ' + name + '.' : 'Microphone set to automatic.'; }
  catch (error) { $('dict-status').textContent = String(error.message || error || 'Cannot change the microphone.'); }
};
dictationPanel.addEventListener('toggle', () => { if (dictationPanel.open && !dictRecorder) void loadMicDevices(); if (dictationPanel.open && !speaking && !sampling) void loadNativeVoices(); });
const readSnapshots = new Map(), readSpoken = new Map();
const voiceFeedback = document.createElement('div'); voiceFeedback.id = 'voice-feedback';
voiceFeedback.setAttribute('role', 'status'); voiceFeedback.hidden = true;
document.querySelector('.composer').before(voiceFeedback);
let voiceFeedbackTimer = null, voiceSendTracking = null;
function voiceResult(text) {
  clearTimeout(voiceFeedbackTimer);
  voiceFeedback.textContent = text; voiceFeedback.title = text; voiceFeedback.hidden = false;
  voiceFeedbackTimer = setTimeout(() => { voiceFeedback.hidden = true; }, 6000);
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
  $('handsfree').setAttribute('aria-label', handsfree ? 'Stop listening' : 'Start hands-free');
  $('handsfree').innerHTML = controlIcon('handsfree');
  $('handsfree').title = text + '. ' + (handsfree ? 'Hands-free ON: speak, pause, review draft, then say "submit message".' : 'Hands-free OFF: ordinary dictation does not execute voice commands.');
  $('speech-stop').hidden = !speaking;
  updateSampleButton();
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
  if (!autoReadEnabled || !$('auto-read')?.checked || !prior) return;
  const pending = readPending.get(id) || new Map();
  for (const [key, text] of current) if (prior.get(key) !== text) pending.set(key, text);
  readPending.set(id, pending);
  if (!['idle', 'done'].includes(status) || speaking || readbackNeedsGesture) return;
  // Filter the chronological transcript once. Never put the newest response
  // before older progress records accumulated while the session was working.
  const fresh = [...current].filter(([key, text]) => text &&
    readSpoken.get(id + key) !== text &&
    (prior.get(key) !== text || pending.get(key) === text));
  if (fresh.length) {
    const recent = readRecentText.get(id) || new Map();
    const unique = [];
    const batchSeen = new Set();
    for (const entry of fresh) {
      const fingerprint = speechFingerprint(entry[1]);
      if ((recent.get(fingerprint) || 0) > Date.now() - 120000 || batchSeen.has(fingerprint)) {
        readSpoken.set(id + entry[0], entry[1]); pending.delete(entry[0]);
      } else { unique.push(entry); batchSeen.add(fingerprint); }
    }
    if (!unique.length) return;
    const started = speakText(unique.map(([, text]) => text).join('\n'), () => {
      for (const [key, text] of fresh) readSpoken.set(id + key, text);
      const remaining = readPending.get(id);
      for (const [key, text] of fresh) if (remaining?.get(key) === text) remaining.delete(key);
    });
    if (started) {
      automaticSpeech = {id, entries:unique};
      for (const [, text] of unique) recent.set(speechFingerprint(text), Date.now());
      for (const [text, time] of recent) if (time < Date.now() - 120000) recent.delete(text);
      readRecentText.set(id, recent);
    } else voiceResult('Read-back waiting: no local browser voice is available. Check browser/system speech voices.');
  }
}
const readPending = new Map();
const readRecentText = new Map();
let automaticSpeech = null;
function speechFingerprint(text) { return text.replace(/\s+/g, ' ').trim(); }
let activeUtterance = null;
let readbackVoiceUri = null;
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (autoReadEnabled) refresh(); });
// Audio activation is page-local, never restored from browser-wide storage or
// a browser-restored checkbox. Hands-free gets only a temporary grant.
let autoReadEnabled = false, autoReadBeforeHandsfree = null;
$('auto-read').checked = false; $('auto-read').autocomplete = 'off';
let readbackNeedsGesture = false;
function setAutoRead(enabled) {
  autoReadEnabled = enabled;
  $('auto-read').checked = enabled;
  readPending.clear(); readSnapshots.clear(); readbackNeedsGesture = false;
  if (!enabled && automaticSpeech) stopSpeech(false);
}
$('auto-read').onchange = () => {
  const enabled = $('auto-read').checked;
  if (handsfree) autoReadBeforeHandsfree = enabled;
  setAutoRead(enabled);
};
function stopSpeech(resume = true) {
  activeUtterance = null;
  if (automaticSpeech) {
    for (const [key, text] of automaticSpeech.entries) {
      readSpoken.set(automaticSpeech.id + key, text);
      if (readPending.get(automaticSpeech.id)?.get(key) === text) readPending.get(automaticSpeech.id).delete(key);
    }
    automaticSpeech = null;
  }
  stopGatewayAudio();
  speechEpoch++; speaking = false; $('speech-stop').hidden = true; window.speechSynthesis?.cancel();
  if (nativeVoiceList.length) void invoke('native_speak_stop').catch(() => {});
  const epoch = voiceEpoch;
  if (resume) setTimeout(() => resumeHandsfree(epoch), 300); else voiceState(handsfree ? 'Draft ready' : 'Stopped');
}
// Native system voice (macOS app): Enhanced/Premium voices the web view cannot see, spoken by the system through the
// native bridge. Mirrors speakLocal's flow; stopSpeech() stops it.
function speakNative(text, choice, onComplete) {
  readbackNeedsGesture = false;
  stopSpeech(false);
  const epoch = voiceEpoch, speech = ++speechEpoch, thread = selected;
  if (handsfree) { dictDeleted++; dictAbort?.abort(); dictStop(); }
  speaking = true; voiceState('Speaking');
  invoke('native_speak', {voice: choice.name, text}).then(() => {
    if (speech !== speechEpoch) return;
    speaking = false; $('speech-stop').hidden = true;
    onComplete?.(); automaticSpeech = null;
    if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
  }).catch(error => {
    if (speech !== speechEpoch) return;
    speaking = false; $('speech-stop').hidden = true;
    voiceResult('System voice failed (' + String(error?.message || error).slice(0, 80) + '). Trying this device\'s basic voice.');
    // Continue with a basic voice if there is one; otherwise keep hands-free listening instead of stranding it.
    if (!speakLocal(text, onComplete, false) && handsfree && selected === thread && epoch === voiceEpoch) setTimeout(() => resumeHandsfree(epoch), 300);
  });
  return true;
}
function speakLocal(text, onComplete = null, allowNative = true) {
  const choice = localVoiceChoice(allowNative);
  if (choice) readbackVoiceUri = choice.id;
  if (choice?.native && text) return speakNative(text, choice, onComplete);
  const voice = choice?.voice;
  if (!voice || !text || !window.SpeechSynthesisUtterance) { voiceState('Local readback unavailable (no local voice/text)'); return false; }
  readbackNeedsGesture = false;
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
    speaking = false; $('speech-stop').hidden = true; activeUtterance = null;
    onComplete?.(); automaticSpeech = null;
    if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
  };
  utterance.onerror = event => {
    if (speech !== speechEpoch) return;
    speaking = false; $('speech-stop').hidden = true; activeUtterance = null;
    readbackNeedsGesture = true;
    voiceResult('Read-back blocked (' + (event.error || 'browser speech error') + '). Tap a response speaker to enable playback. Auto-read remains enabled.');
    if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
  };
  try { window.speechSynthesis.speak(utterance); return true; }
  catch { speaking = false; $('speech-stop').hidden = true; activeUtterance = null; voiceResult('Browser blocked read-back. Click Read aloud to start playback.'); return false; }
}
// Gateway read-back (cloud): the server's voice gateway provider turns reply text into speech. Only the text of
// responses that are read aloud is sent; the local voice stays the default and the fallback.
let speechEnginePref = 'local', gatewayAudio = null;
try { speechEnginePref = localStorage.getItem('harken.speechEngine') === 'gateway' ? 'gateway' : 'local'; } catch {}
function speechProvider() { return dictProviders.find(p => p.speech === true && p.configured); }
function speechEngine() { return speechEnginePref === 'gateway' && speechProvider() ? 'gateway' : 'local'; }
function updateSpeechEngine() {
  const select = $('speech-engine'); if (!select) return;
  select.querySelector('option[value="gateway"]').disabled = !speechProvider();
  select.value = speechEngine();
  fillVoices();
}
// Voice picker: lists this device's voices for the local engine, or the voices the server host allows for the
// gateway engine. The choice is remembered per engine on this device.
let localVoicePref = null, gatewayVoicePref = null, sampling = false;
try { localVoicePref = localStorage.getItem('harken.localVoice') || null; gatewayVoicePref = localStorage.getItem('harken.gatewayVoice') || null; } catch {}
const SAMPLE_TEXT = 'Hello, this is a sample of this voice.';
// The system lists voices alphabetically, which puts novelty voices ("Albert", "Bad News", "Bells") first and made
// read-back sound unnatural. Rank them instead: downloaded Premium/Enhanced/Siri voices, then well-known natural
// English voices, then the rest; novelty and robotic voices last.
const NATURAL_VOICES = /^(ava|allison|samantha|zoe|evan|nathan|tom|susan|serena|daniel|karen|moira|tessa|kate|oliver|stephanie|isha|lee|matilda|jamie|aaron|nicky|noelle)\b/i;
const NOVELTY_VOICES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
function voiceScore(v) {
  const name = v.name || '';
  let score = /^en[-_](US|GB)\b/i.test(v.lang) ? 10 : /^en\b/i.test(v.lang) ? 6 : 0;
  if (/premium/i.test(name)) score += 40; else if (/enhanced/i.test(name)) score += 30; else if (/siri/i.test(name)) score += 35;
  if (NATURAL_VOICES.test(name)) score += 15;
  if (NOVELTY_VOICES.test(name)) score -= 60;
  return score;
}
// In the macOS app the system lists every installed voice (including Enhanced and Premium ones the web view hides), so
// those are used when available; otherwise the web view's own local voices.
let nativeVoiceList = [];
async function loadNativeVoices() {
  if (!desktop) return;
  try {
    const result = await invoke('native_voices');
    nativeVoiceList = Array.isArray(result?.voices) ? result.voices.filter(v => typeof v?.name === 'string' && typeof v?.lang === 'string') : [];
  } catch { nativeVoiceList = []; }
  fillVoices();
}
function localVoices(allowNative = true) {
  const entries = allowNative && nativeVoiceList.length
    ? nativeVoiceList.map(v => ({id: 'native:' + v.name, name: v.name, lang: v.lang, native: true}))
    : (window.speechSynthesis?.getVoices() || []).filter(v => v.localService === true).map(v => ({id: v.voiceURI, name: v.name, lang: v.lang, voice: v}));
  return entries.map((v, i) => ({v, i, score: voiceScore(v)})).sort((a, b) => b.score - a.score || a.i - b.i).map(x => x.v);
}
function localVoiceChoice(allowNative = true) {
  const voices = localVoices(allowNative);
  return voices.find(v => v.id === localVoicePref) || voices.find(v => v.id === readbackVoiceUri) || voices[0];
}
function gatewayVoiceChoice() {
  const provider = speechProvider(), voices = provider?.voices || [];
  return voices.includes(gatewayVoicePref) ? gatewayVoicePref : (provider?.voice || voices[0] || null);
}
function fillVoices() {
  const select = $('speech-voice'); if (!select) return;
  const gateway = speechEngine() === 'gateway';
  const choices = gateway ? (speechProvider()?.voices || []).map(v => ({value: v, label: v})) : localVoices().map(v => ({value: v.id, label: v.name + ' (' + v.lang + ')'}));
  select.replaceChildren(...choices.map(c => { const option = document.createElement('option'); option.value = c.value; option.textContent = c.label; return option; }));
  const current = gateway ? gatewayVoiceChoice() : localVoiceChoice()?.id;
  if (current) select.value = current;
  $('speech-voice-label').hidden = !choices.length;
  updateSampleButton();
}
function updateSampleButton() {
  const button = $('voice-sample'); if (!button) return;
  const gateway = speechEngine() === 'gateway';
  button.disabled = sampling || handsfree || !$('speech-voice').options.length;
  button.textContent = sampling ? 'Playing sample...' : 'Play sample';
  button.title = handsfree ? 'Stop hands-free first: the microphone would hear the sample.'
    : gateway ? 'Play a short sample in the selected voice (one gateway call: the sample text is sent to the voice gateway).' : 'Play a short sample in the selected voice on this device.';
}
window.speechSynthesis?.addEventListener?.('voiceschanged', () => fillVoices());
function stopGatewayAudio() {
  if (!gatewayAudio) return;
  const {audio, url, cancel} = gatewayAudio; gatewayAudio = null;
  audio.pause(); URL.revokeObjectURL(url); cancel();
}
// The server accepts 1500 characters per request and returns a piece only once it is fully generated (about 2.5 s
// for a sentence, 8 s for 1,200 characters). So the first piece is small, to start playing quickly, and later
// pieces are large (they are fetched while the previous one plays). At most ~6000 characters are read.
const SPEECH_FIRST = 250, SPEECH_NEXT = 1200;
function speechChunks(text) {
  const out = []; let rest = text.replace(/[ \t]+\n/g, '\n').trim();
  while (rest && out.length < 6) {
    const limit = out.length ? SPEECH_NEXT : SPEECH_FIRST, floor = Math.min(400, limit / 3);
    if (rest.length <= limit) { out.push(rest); break; }
    let cut = Math.max(rest.lastIndexOf('\n', limit), rest.lastIndexOf('. ', limit) + 1, rest.lastIndexOf('? ', limit) + 1, rest.lastIndexOf('! ', limit) + 1);
    if (cut < floor) cut = rest.lastIndexOf(' ', limit);
    if (cut < floor) cut = limit;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  return out.filter(Boolean);
}
async function fetchSpeech(text, voice = null) {
  const payload = {provider: speechProvider().id, text, ...(voice ? {voice} : {})};
  let result;
  if (desktop) result = await invoke('speech_synthesize', {payload});
  else {
    const response = await mutationFetch('/api/speech', {method:'POST', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(70000)});
    result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Read-back failed');
  }
  if (result?.mime !== 'audio/wav' || typeof result.audio_base64 !== 'string') throw new Error('Invalid read-back response');
  return new Blob([Uint8Array.from(atob(result.audio_base64), c => c.charCodeAt(0))], {type:'audio/wav'});
}
function playGatewayAudio(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), audio = new Audio(url);
    const entry = {audio, url, cancel: resolve}; gatewayAudio = entry;
    const release = () => { if (gatewayAudio === entry) { gatewayAudio = null; URL.revokeObjectURL(url); } };
    audio.onended = () => { release(); resolve(); };
    audio.onerror = () => { release(); reject(new Error('Audio playback failed')); };
    audio.play().catch(error => { release(); reject(error); });
  });
}
function speakGateway(text, onComplete) {
  const chunks = speechChunks(text);
  if (!chunks.length) { voiceState('Read-back unavailable (no text)'); return false; }
  readbackNeedsGesture = false;
  stopSpeech(false);
  const epoch = voiceEpoch, speech = ++speechEpoch, thread = selected;
  if (handsfree) { dictDeleted++; dictAbort?.abort(); dictStop(); }
  const voice = gatewayVoiceChoice();
  speaking = true; voiceState('Speaking (gateway voice)');
  void (async () => {
    let played = 0;
    try {
      let next = fetchSpeech(chunks[0], voice); next.catch(() => {});
      for (let i = 0; i < chunks.length; i++) {
        const blob = await next;
        if (speech !== speechEpoch) return;
        next = i + 1 < chunks.length ? fetchSpeech(chunks[i + 1], voice) : null; next?.catch(() => {});
        await playGatewayAudio(blob);
        if (speech !== speechEpoch) return;
        played = i + 1;
      }
      speaking = false; $('speech-stop').hidden = true;
      onComplete?.(); automaticSpeech = null;
      if (selected === thread) setTimeout(() => resumeHandsfree(epoch), 300);
    } catch (error) {
      if (speech !== speechEpoch) return;
      speaking = false; $('speech-stop').hidden = true; stopGatewayAudio();
      voiceResult('Gateway voice failed (' + String(error?.message || error).slice(0, 80) + '). Using the local voice for this response.');
      // Continue with the local voice from the piece that failed; never re-read what was already spoken.
      if (!speakLocal(chunks.slice(played).join(' ') || text, onComplete) && handsfree && selected === thread && epoch === voiceEpoch) {
        // No local voice to continue with: read-back stopped the microphone, so resume the same hands-free loop
        // instead of leaving it on with nothing capturing.
        voiceResult('Gateway voice failed and this device has no local voice, so the response was not read. Still listening.');
        setTimeout(() => resumeHandsfree(epoch), 300);
      }
    }
  })();
  return true;
}
$('speech-voice').onchange = () => {
  const value = $('speech-voice').value;
  if (speechEngine() === 'gateway') { gatewayVoicePref = value; try { localStorage.setItem('harken.gatewayVoice', value); } catch {} }
  else { localVoicePref = value; readbackVoiceUri = value; try { localStorage.setItem('harken.localVoice', value); } catch {} }
};
$('voice-sample').onclick = async () => {
  if (handsfree || sampling) return;
  const gateway = speechEngine() === 'gateway';
  stopSpeech(false);
  const sample = ++speechEpoch;
  sampling = true; updateSampleButton();
  try {
    if (gateway) {
      const blob = await fetchSpeech(SAMPLE_TEXT, gatewayVoiceChoice());
      if (sample === speechEpoch) await playGatewayAudio(blob);
    } else {
      const choice = localVoiceChoice();
      if (choice?.native) await invoke('native_speak', {voice: choice.name, text: SAMPLE_TEXT});
      else {
        if (!choice?.voice || !window.SpeechSynthesisUtterance) throw new Error('no local voice');
        await new Promise(resolve => {
          const utterance = new SpeechSynthesisUtterance(SAMPLE_TEXT); utterance.voice = choice.voice;
          utterance.onend = utterance.onerror = resolve;
          activeUtterance = utterance; window.speechSynthesis.speak(utterance);
        });
        activeUtterance = null;
      }
    }
  } catch (error) { voiceResult('Sample failed (' + String(error?.message || error).slice(0, 80) + ').'); }
  finally { sampling = false; updateSampleButton(); }
};
function speakText(text, onComplete = null) { return speechEngine() === 'gateway' ? speakGateway(text, onComplete) : speakLocal(text, onComplete); }
$('speech-stop').innerHTML = controlIcon('stop');
$('speech-stop').setAttribute('aria-label', 'Stop readback'); $('speech-stop').title = 'Stop readback';
voiceState('Stopped');
$('speech-stop').onclick = () => stopSpeech();
$('speech-engine').onchange = () => {
  speechEnginePref = $('speech-engine').value === 'gateway' ? 'gateway' : 'local';
  try { localStorage.setItem('harken.speechEngine', speechEnginePref); } catch {}
  stopSpeech(false); updateSpeechEngine();
  if (speechEngine() === 'gateway') voiceResult('Gateway voice ON: the text of responses read aloud is sent to the voice gateway configured on the Harken server. Code blocks and tool output are skipped.');
};
function stopHandsfree() {
  if (handsfree && nativeRecorder) void invoke('native_stt_keep_warm', {on: false}).catch(() => {});
  dictCancelled = true;
  handsfree = false; voiceEpoch++; voiceThread = null;
  if (autoReadBeforeHandsfree !== null) {
    const restore = autoReadBeforeHandsfree; autoReadBeforeHandsfree = null;
    setAutoRead(restore);
  }
  dictDeleted++; dictAbort?.abort(); dictStop(); dictClip = null;
  $('handsfree')?.setAttribute('aria-pressed', 'false');
  if ($('handsfree')) $('handsfree').innerHTML = controlIcon('handsfree');
  if ($('voice-state')) voiceState('Stopped');
  dictState();
}
function resumeHandsfree(epoch) {
  if (!handsfree || epoch !== voiceEpoch || speaking || selected !== voiceThread) return;
  if (!handsfreeProvider(dictProvider()) || !dictProvider()?.configured) { stopHandsfree(); return; }
  if (dictPending || dictStarting || dictRecorder) return;
  voiceState('Listening'); vadVoice = 0; vadLast = 0; vadNoise = 0.004; vadSampleAt = Date.now(); vadFrames = 0; vadHot = 0;
  void startDictation();
}
$('handsfree').onclick = () => {
  if (handsfree) { stopHandsfree(); voiceResult('Hands-free OFF. Draft preserved.'); return; }
  // The macOS app listens with its native recorder; browsers need secure capture plus WebAudio for levels.
  const canCapture = nativeRecorder || (window.isSecureContext && navigator.mediaDevices?.getUserMedia && window.MediaRecorder && (window.AudioContext || window.webkitAudioContext));
  if (!canCapture || !selected || !dictProvider()?.configured || !handsfreeProvider(dictProvider()) || dictPending || dictStarting || dictRecorder) {
    voiceState('Hands-free requires an idle microphone, selected thread, configured local (or hands-free capable) provider, secure microphone capture and WebAudio in this browser/WebView.'); return;
  }
  handsfree = true; voiceThread = selected; voiceEpoch++;
  // Include playback only for this hands-free session; never persist the grant.
  autoReadBeforeHandsfree = autoReadEnabled;
  setAutoRead(true);
  $('handsfree').setAttribute('aria-pressed', 'true'); $('handsfree').innerHTML = controlIcon('handsfree');
  voiceResult('Hands-free ON. ' + (dictProvider().local ? '' : 'Cloud provider: every phrase you speak is sent to the ' + dictProvider().id + ' service until you stop. ') + 'Speak your prompt, pause, review the draft, then say "submit message" separately.');
  const epoch = voiceEpoch;
  if (nativeRecorder) {
    // Keep the Mac microphone open between phrases (nothing is stored then) so every phrase starts at once,
    // even on a Bluetooth headset whose first start takes seconds.
    voiceState('Opening microphone...');
    invoke('native_stt_keep_warm', {on: true}).then(() => resumeHandsfree(epoch), error => {
      if (epoch !== voiceEpoch) return;
      stopHandsfree(); voiceState(String(error?.message || error || 'Microphone unavailable.'));
    });
  } else resumeHandsfree(epoch);
};
function normalizeVoiceCommand(text) {
  // Ignore only case, horizontal spacing and trailing punctuation. No wake
  // prefixes, embedded sentences, spelling guesses or fuzzy matches.
  return text.trim().toLowerCase().replace(/[.,!?;:]+$/g, '').trim().replace(/[ \t]+/g, ' ');
}
function voiceTranscript(text, epoch, target) {
  if (!handsfree || epoch !== voiceEpoch || target !== selected || target !== voiceThread) return;
  const command = normalizeVoiceCommand(text);
  const phrases = text.toLowerCase().split(/[.!?\n]+/).map(s => s.trim()).filter(Boolean);
  const repeated = phrases.some((phrase, i) => phrase === phrases[i + 1] && phrase === phrases[i + 2]);
  const ambiguousCommand = (text.toLowerCase().match(/\b(?:submit[ \t]+message|stop[ \t]+listening|discard)\b/g) || []).length > 1;
  if (repeated || ambiguousCommand) {
    stopHandsfree();
    voiceState('Paused: ambiguous or repeated speech. Review the raw result; draft unchanged.');
    openVoiceSettings();
    return;
  }
  if (command === 'stop listening') { stopHandsfree(); voiceResult('Heard: "stop listening". Hands-free OFF.'); return; }
  if (command === 'discard') { $('prompt').value = ''; $('prompt').dispatchEvent(new Event('input')); voiceState('Draft ready (cleared)'); voiceResult('Heard: "discard". Draft cleared.'); return; }
  if (command === 'submit message') {
    composer();
    if (screenshotDrafts.has(selected)) { voiceResult('Screenshot requires explicit Send click. Nothing sent.'); return; }
    if ($('prompt').value.trim() && !/^[\s]*[\/<]/.test($('prompt').value) && !$('send-button').disabled) {
      voiceSendTracking = {thread:selected, requestId:null};
      voiceResult('Heard: "submit message". ' + (shouldQueue() ? 'Adding draft to queue...' : 'Submitting draft...') + ' Watch the message in the conversation; do not repeat.');
      void submitPrompt(false);
    } else {
      const reason = !$('prompt').value.trim() ? 'There is no draft to send; the previous one may already be submitted.' : /^[\s]*[\/<]/.test($('prompt').value) ? 'Voice sending commands is not supported.' : $('send-button').title;
      voiceResult('Heard: "submit message". NOT SENT: ' + reason);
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
const mobileToolsButton = document.createElement('button');
mobileToolsButton.id = 'mobile-tools-trigger'; mobileToolsButton.type = 'button';
mobileToolsButton.setAttribute('aria-label', 'More composer actions'); mobileToolsButton.title = 'More composer actions';
mobileToolsButton.setAttribute('aria-haspopup', 'dialog');
mobileToolsButton.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
$('prompt').before(mobileToolsButton);
const mobileTools = document.createElement('dialog'); mobileTools.id = 'mobile-tools-dialog';
mobileTools.setAttribute('aria-label', 'Composer actions');
mobileTools.innerHTML = '<div class="settings-header"><h2>Composer actions</h2><button type="button" id="mobile-tools-close" aria-label="Close composer actions">Close</button></div><div id="mobile-tools-body"><button id="stop-agent" type="button" hidden>Stop agent</button></div>';
document.body.append(mobileTools);
$('stop-agent').onclick = () => { mobileTools.close(); void stopAgent(); };
const mobileActionControls = [document.querySelector('.picker-anchor'), $('attach-screenshot'), $('handsfree')];
const mobileActionHomes = mobileActionControls.map(node => { const marker=document.createComment('composer action home'); node.before(marker); return marker; });
const compactComposer = matchMedia('(max-width:650px)');
function placeMobileActions() {
  mobileActionControls.forEach((node,index) => {
    if (compactComposer.matches) $('mobile-tools-body').append(node);
    else mobileActionHomes[index].after(node);
  });
  if (!compactComposer.matches && mobileTools.open && !interruptEnabled) mobileTools.close();
}
placeMobileActions(); compactComposer.addEventListener('change',placeMobileActions);
mobileToolsButton.onclick = () => { mobileTools.showModal(); mobileToolsButton.setAttribute('aria-expanded','true'); };
$('mobile-tools-close').onclick = () => mobileTools.close();
mobileTools.addEventListener('close', () => { closePicker(); mobileToolsButton.setAttribute('aria-expanded','false'); mobileToolsButton.focus({preventScroll:true}); });
mobileTools.addEventListener('click', event => { if(event.target===mobileTools){const rect=mobileTools.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)mobileTools.close();} });
$('attach-screenshot').addEventListener('click', () => { if(mobileTools.open)mobileTools.close(); });
$('handsfree').addEventListener('click', () => { if(mobileTools.open)mobileTools.close(); });
restoreDraft(); refresh(); setInterval(refresh, 3000);
