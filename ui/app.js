'use strict';
const $ = id => document.getElementById(id);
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
function navigation() {
  const nav = $('projects'); nav.replaceChildren();
  const query = $('search').value.toLowerCase();
  const groups = new Map();
  for (const thread of threads) {
    if (!(thread.project + thread.title).toLowerCase().includes(query)) continue;
    const key = thread.server + ':' + thread.project;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(thread);
  }
  $('count').textContent = groups.size;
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
        selected = thread.id;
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
    threads = (await api('/api/threads')).threads;
    navigation();
    const id = selected;
    const thread = threads.find(t => t.id === id);
    if (id && !thread) {
      $('messages').replaceChildren(); previous = '';
      $('notice').textContent = 'Session ended or changed. Select a verified thread again.';
      selected = null;
      try { localStorage.removeItem('harken.selectedThread'); } catch {}
      $('title').textContent = 'Select a thread'; $('project').textContent = 'WORKSPACE';
      navigation();
    } else if (thread) {
      $('title').textContent = thread.title; $('project').textContent = thread.project;
      const data = await api('/api/messages?thread=' + encodeURIComponent(id));
      if (id !== selected) return;
      $('notice').textContent = data.notice + (data.bounded ? ' Showing a bounded recent window.' : '');
      const signature = JSON.stringify(data.messages);
      if (signature !== previous) {
        const view = $('messages');
        const nearBottom = view.scrollHeight - view.scrollTop - view.clientHeight < 100;
        view.replaceChildren();
        for (const message of data.messages) {
          const article = document.createElement('article'); article.className = message.role;
          const role = document.createElement('div'); role.className = 'role'; role.textContent = message.role === 'user' ? 'YOU' : 'ASSISTANT';
          const text = document.createElement('div'); text.className = 'markdown'; text.append(renderMarkdown(message.text));
          article.append(role, text); view.append(article);
        }
        if (!previous || nearBottom) view.scrollTop = view.scrollHeight;
        previous = signature;
      }
    }
    $('connection').textContent = 'Connected / read only';
  } catch (error) {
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
$('search').addEventListener('input', navigation);
window.addEventListener('focus', refresh);
function clearConnectionView() {
  threads = []; selected = null; previous = '';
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
refresh(); setInterval(refresh, 3000);
