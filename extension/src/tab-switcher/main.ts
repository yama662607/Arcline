import './style.css';
import {
  noHotkeyModifierHeld,
  type SwitcherFromView,
  type SwitcherInput,
  type SwitcherToView,
  switcherKeyDown,
  switcherModifiersReleased,
  TAB_SWITCHER_PORT,
  type TabSwitcherItem,
} from '../core/tab-switcher';

// The hotkey tab switcher view. It only draws: the Service Worker owns the selection and decides
// when to switch (see background/tab-switcher-host.ts). Shown either in a frame the content script
// mounts in the page (`?surface=frame`) or in its own small window (`?surface=window`). The URL
// fragment names the session this view belongs to.

const surface =
  new URLSearchParams(location.search).get('surface') === 'frame' ? 'frame' : 'window';
const sessionId = location.hash.slice(1);
document.documentElement.classList.add(surface);
const panelEl = document.getElementById('panel') as HTMLElement;
const listEl = document.getElementById('switcher') as HTMLElement;
const hintEl = document.getElementById('hint') as HTMLElement;
const ja = navigator.language.toLowerCase().startsWith('ja');
hintEl.textContent = ja
  ? '同じキーで次へ ・ ⇧で戻る ・ 1–9 で直接 ・ 離すと切り替え ・ Esc で閉じる'
  : 'Same key: next · ⇧: back · 1–9: jump · Release to switch · Esc: close';

let rendered = false;
let closed = false;

/** Tells the page that mounted this frame to show or remove it. Never carries tab data. */
function tellParent(type: 'arcline:switcher-ready' | 'arcline:switcher-closed'): void {
  if (surface === 'frame' && window.parent !== window) window.parent.postMessage({ type }, '*');
}

function close(): void {
  if (closed) return;
  closed = true;
  if (surface === 'window') window.close();
  else tellParent('arcline:switcher-closed');
}

const port = chrome.runtime.connect({ name: TAB_SWITCHER_PORT });
// The Service Worker ended the session, or went away: never leave a dead switcher on screen.
port.onDisconnect.addListener(close);
const send = (msg: SwitcherFromView): void => {
  if (closed) return;
  try {
    port.postMessage(msg);
  } catch {
    close();
  }
};
const sendInput = (input: SwitcherInput) => send({ type: 'input', input });
send({ type: 'hello', session: sessionId });
// A release that happened before this module loaded (public/tab-switcher-early.js saw it).
if (
  (window as { __arclineSwitcherEarly?: { released: boolean } }).__arclineSwitcherEarly?.released
) {
  sendInput({ type: 'release' });
}

function shortHost(url: string): string {
  if (url.startsWith(`chrome-extension://${chrome.runtime.id}/`)) return 'Arcline';
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return `${u.protocol}//${u.host}`;
    return u.hostname.replace(/^www\./, '') || u.protocol.replace(':', '');
  } catch {
    return url;
  }
}

function faviconUrl(pageUrl: string): string {
  return `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;
}

function render(items: TabSwitcherItem[], selectedIndex: number): void {
  listEl.replaceChildren();
  items.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = i === selectedIndex ? 'card selected' : 'card';
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', String(i === selectedIndex));
    card.dataset.tabId = String(item.id);
    const digit = document.createElement('span');
    digit.className = 'digit';
    digit.textContent = String(i + 1);
    const preview = document.createElement('div');
    preview.className = 'preview';
    const badge = document.createElement('div');
    badge.className = 'badge';
    const img = document.createElement('img');
    img.alt = '';
    img.src = faviconUrl(item.url);
    badge.append(img);
    const hostEl = document.createElement('div');
    hostEl.className = 'host';
    hostEl.textContent = shortHost(item.url);
    preview.append(badge, hostEl);
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = item.title;
    card.append(digit, preview, title);
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      sendInput({ type: 'pick', index: i });
    });
    listEl.append(card);
  });
  listEl.children[selectedIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

port.onMessage.addListener((msg: SwitcherToView) => {
  if (msg?.type !== 'render') return;
  if (msg.accentHex) {
    document.documentElement.style.setProperty('--accent', msg.accentHex);
    document.documentElement.style.setProperty('--accent-bg', `${msg.accentHex}38`);
  }
  render(msg.items, msg.selectedIndex);
  if (!rendered) {
    rendered = true;
    tellParent('arcline:switcher-ready');
  }
});

// Keys reach this view when it has focus: always in its own window, and in the page frame only
// after a click moved focus into it (until then the page forwards them).
window.addEventListener(
  'keydown',
  (e) => {
    const action = switcherKeyDown(e);
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    sendInput(action);
  },
  true,
);

window.addEventListener(
  'keyup',
  (e) => {
    if (switcherModifiersReleased(e)) sendInput({ type: 'release' });
  },
  true,
);

// A release this view could not see (it happened before the window had focus) shows up as a
// pointer move without the modifier.
window.addEventListener('pointermove', (e) => {
  if (noHotkeyModifierHeld(e)) sendInput({ type: 'release' });
});

// Clicking outside the cards closes the switcher without switching.
document.addEventListener('click', (e) => {
  if (!panelEl.contains(e.target as Node)) sendInput({ type: 'cancel' });
});

// Clicking another window or app closes the switcher without pulling focus back. In the page the
// view only has focus after a click into it, and the frame covers the page, so a blur there also
// means focus left for the address bar or another app.
window.addEventListener('blur', () => sendInput({ type: 'dismiss' }));

// In the page, focus stays where the user left it (a text field keeps its caret); the page
// forwards the keys.
if (surface === 'window') listEl.focus();
