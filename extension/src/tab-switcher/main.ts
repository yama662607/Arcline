import './style.css';
import { IS_MAC } from '../core/platform';
import { completeSettings } from '../core/settings';
import type { Settings } from '../core/types';
import {
  defaultSwitcherKeys,
  formatSwitcherKey,
  noHotkeyModifierHeld,
  resolveSwitcherKeys,
  SWITCHER_NAVS,
  type SwitcherFromView,
  type SwitcherInput,
  type SwitcherKeyBindings,
  type SwitcherNav,
  type SwitcherToView,
  switcherKeyDown,
  switcherModifiersReleased,
  TAB_SWITCHER_PORT,
  type TabSwitcherItem,
  type TabSwitcherRow,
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

const NAV_ARROW: Record<SwitcherNav, string> = { right: '→', left: '←', down: '↓', up: '↑' };
const IS_ARROW_KEY = /^Arrow/;

/** "→ Q F  ← E ⇧Q  ↓ N  ↑ P · Release to switch · Esc": the bound letters, two per direction. */
function hintText(keys: SwitcherKeyBindings): string {
  const moves = SWITCHER_NAVS.map((nav) => {
    const letters = keys[nav]
      .filter((k) => !IS_ARROW_KEY.test(k) && !k.endsWith('Tab'))
      .slice(0, 2)
      .map((k) => formatSwitcherKey(k, IS_MAC));
    return [NAV_ARROW[nav], ...letters].join(' ');
  }).join('   ');
  return ja
    ? `${moves}  ・  離すと移動  ・  1–9 で直接  ・  Esc で閉じる`
    : `${moves}  ·  Release to switch  ·  1–9 jump  ·  Esc close`;
}

let keys = defaultSwitcherKeys(IS_MAC);
hintEl.textContent = hintText(keys);
// The user's own keys, when they set any (Settings → Shortcuts).
void chrome.storage.local
  .get('arcline:settings')
  .then((res) => {
    keys = resolveSwitcherKeys(
      completeSettings(res['arcline:settings'] as Partial<Settings> | undefined).switcherKeys,
      IS_MAC,
    );
    hintEl.textContent = hintText(keys);
  })
  .catch(() => undefined);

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

function card(item: TabSwitcherItem, i: number, compact: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = compact ? 'card compact' : 'card';
  el.setAttribute('role', 'option');
  el.dataset.tabId = String(item.id);
  const digit = document.createElement('span');
  digit.className = 'digit';
  digit.textContent = String(i + 1);
  const img = document.createElement('img');
  img.alt = '';
  img.src = faviconUrl(item.url);
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = item.title;
  if (compact) {
    el.append(digit, img, title);
    return el;
  }
  const preview = document.createElement('div');
  preview.className = 'preview';
  const badge = document.createElement('div');
  badge.className = 'badge';
  badge.append(img);
  const hostEl = document.createElement('div');
  hostEl.className = 'host';
  hostEl.textContent = shortHost(item.url);
  preview.append(badge, hostEl);
  if (item.spaceColor) {
    const dot = document.createElement('span');
    dot.className = 'space-dot';
    dot.style.background = item.spaceColor;
    preview.append(dot);
  }
  el.append(digit, preview, title);
  return el;
}

/**
 * One card width for every row, so columns line up: as wide as fits the longest row in the space
 * the panel may take (the page frame keeps the panel within 94% of the page, at most 1500px).
 */
function fitCardWidth(rows: TabSwitcherRow[]): void {
  const most = Math.max(1, ...rows.map((r) => r.items.length));
  const panel = surface === 'frame' ? Math.min(window.innerWidth * 0.94, 1500) : window.innerWidth;
  // Label column 92px, side padding 2×20px, 10px between cards.
  const room = panel - 92 - 40 - (most - 1) * 10;
  const width = Math.max(72, Math.min(167, Math.floor(room / most)));
  document.documentElement.style.setProperty('--card-w', `${width}px`);
}

function render(rows: TabSwitcherRow[], selectedRow: number, selectedCol: number): void {
  fitCardWidth(rows);
  listEl.replaceChildren();
  rows.forEach((row, r) => {
    if (row.items.length === 0) return;
    const rowEl = document.createElement('div');
    rowEl.className = `row ${row.kind}${r === selectedRow ? ' active' : ''}`;
    rowEl.setAttribute('role', 'group');
    const label = document.createElement('div');
    label.className = row.current ? 'label current' : 'label';
    if (row.color) {
      const dot = document.createElement('span');
      dot.className = 'label-dot';
      dot.style.background = row.color;
      label.append(dot);
    }
    const name = document.createElement('span');
    name.className = 'label-name';
    name.textContent = row.kind === 'recent' ? (ja ? '最近' : 'Recent') : row.title;
    label.append(name);
    rowEl.setAttribute('aria-label', name.textContent ?? '');
    const cards = document.createElement('div');
    cards.className = 'cards';
    row.items.forEach((item, i) => {
      const el = card(item, i, row.kind === 'space');
      const selected = r === selectedRow && i === selectedCol;
      if (selected) el.classList.add('selected');
      el.setAttribute('aria-selected', String(selected));
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        sendInput({ type: 'pickAt', row: r, index: i });
      });
      cards.append(el);
    });
    rowEl.append(label, cards);
    listEl.append(rowEl);
  });
  listEl.querySelector('.card.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

port.onMessage.addListener((msg: SwitcherToView) => {
  if (msg?.type !== 'render') return;
  if (msg.accentHex) {
    document.documentElement.style.setProperty('--accent', msg.accentHex);
    document.documentElement.style.setProperty('--accent-bg', `${msg.accentHex}38`);
  }
  render(msg.rows, msg.row, msg.col);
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
    const action = switcherKeyDown(e, keys);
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
