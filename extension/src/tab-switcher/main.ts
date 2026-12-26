import { FRAME_MESSAGE } from '../core/frame-messages';
import './style.css';
import { resolveLanguage } from '../core/i18n';
import { IS_MAC } from '../core/platform';
import { completeSettings, SETTINGS_KEY } from '../core/settings';
import type { Settings } from '../core/types';
import {
  PREVIEW_KEY_PREFIX,
  type PreviewEntry,
  previewKey,
  previewMatches,
} from '../core/tab-previews';
import {
  defaultSwitcherKeys,
  fitSwitcherCard,
  formatSwitcherKey,
  noHotkeyModifierHeld,
  resolveSwitcherKeys,
  SWITCHER_NAVS,
  type SwitcherFromView,
  type SwitcherInput,
  type SwitcherKeyBindings,
  type SwitcherNav,
  type SwitcherToView,
  switcherCardHeight,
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
/** Arcline's language setting once read (Settings → General); the browser's until then. */
let ja = resolveLanguage(undefined) === 'ja';

const NAV_ARROW: Record<SwitcherNav, string> = {
  next: '⇥',
  prev: '⇤',
  right: '→',
  left: '←',
  down: '↓',
  up: '↑',
};
const IS_ARROW_KEY = /^Arrow/;

/** "⇥ Q  ⇤ A ⇧Q  → F  ← B  ↓ N  ↑ P · Release to switch · Esc": bound letters, two per direction. */
function hintText(keys: SwitcherKeyBindings): string {
  const moves = SWITCHER_NAVS.map((nav) => {
    const letters = keys[nav]
      .filter((k) => !IS_ARROW_KEY.test(k) && !k.endsWith('Tab'))
      .slice(0, 2)
      .map((k) => formatSwitcherKey(k, IS_MAC));
    return [NAV_ARROW[nav], ...letters].join(' ');
  }).join('   ');
  return ja
    ? `${moves}  ・  離すと移動  ・  1–9 で直接  ・  ⌫ でタブを閉じる  ・  Esc でやめる`
    : `${moves}  ·  Release to switch  ·  1–9 jump  ·  ⌫ close tab  ·  Esc cancel`;
}

let keys = defaultSwitcherKeys(IS_MAC);
hintEl.textContent = hintText(keys);
// The user's own keys, when they set any (Settings → Shortcuts).
void chrome.storage.local
  .get(SETTINGS_KEY)
  .then((res) => {
    const settings = completeSettings(res[SETTINGS_KEY] as Partial<Settings> | undefined);
    keys = resolveSwitcherKeys(settings.switcherKeys, IS_MAC);
    ja = resolveLanguage(settings.language) === 'ja';
    hintEl.textContent = hintText(keys);
    const recent = listEl.querySelector<HTMLElement>('.row.recent');
    const recentName = recent?.querySelector('.label-name');
    if (recent && recentName) {
      recentName.textContent = ja ? '最近' : 'Recent';
      recent.setAttribute('aria-label', recentName.textContent);
    }
  })
  .catch(() => undefined);

let rendered = false;
let closed = false;

/** Tells the page that mounted this frame to show or remove it. Never carries tab data. */
function tellParent(
  type: typeof FRAME_MESSAGE.switcherReady | typeof FRAME_MESSAGE.switcherClosed,
): void {
  if (surface === 'frame' && window.parent !== window) window.parent.postMessage({ type }, '*');
}

function close(): void {
  if (closed) return;
  closed = true;
  if (surface === 'window') window.close();
  else tellParent(FRAME_MESSAGE.switcherClosed);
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

// Previews of the pages (background/tab-previews.ts), read once per tab while this view lives.
// storage.session is out of reach of the page this frame sits on.
// undefined means the first read is pending, null means an observed absence or deletion.
const previews = new Map<number, PreviewEntry | null | undefined>();

async function loadPreviews(rows: TabSwitcherRow[]): Promise<void> {
  const ids = [...new Set(rows.flatMap((r) => r.items.map((t) => t.id)))].filter(
    (id) => !previews.has(id),
  );
  if (ids.length === 0) return;
  for (const id of ids) previews.set(id, undefined);
  const stored = await chrome.storage.session.get(ids.map(previewKey)).catch(() => ({}));
  for (const id of ids) {
    const entry = (stored as Record<string, PreviewEntry | undefined>)[previewKey(id)];
    if (previews.get(id) === undefined) previews.set(id, entry?.data ? entry : null);
  }
  for (const el of listEl.querySelectorAll<HTMLElement>('.card')) fillPreview(el);
}

/** Puts the page's picture in a card once there is one for the page the tab shows now. */
function fillPreview(cardEl: HTMLElement): void {
  const entry = previews.get(Number(cardEl.dataset.tabId));
  const url = cardEl.dataset.url ?? '';
  let shot = cardEl.querySelector<HTMLImageElement>('img.shot');
  if (!entry || !previewMatches(entry.url, url)) {
    shot?.remove();
    return;
  }
  if (shot?.src === entry.data) return;
  if (!shot) {
    shot = document.createElement('img');
    shot.className = 'shot';
    shot.alt = '';
    shot.decoding = 'async';
    cardEl.querySelector('.preview')?.prepend(shot);
  }
  shot.src = entry.data;
}

// A picture taken while this view is open (the tab just left, at the hotkey) replaces the old one.
chrome.storage.session.onChanged.addListener((changes) => {
  let changed = false;
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(PREVIEW_KEY_PREFIX)) continue;
    const id = Number(key.slice(PREVIEW_KEY_PREFIX.length));
    if (!previews.has(id)) continue;
    const entry = change.newValue as PreviewEntry | undefined;
    previews.set(id, entry?.data ? entry : null);
    changed = true;
  }
  if (!changed) return;
  for (const el of listEl.querySelectorAll<HTMLElement>('.card')) fillPreview(el);
});

/** `spaceDot`: on the recent row, which mixes Spaces; a Space's own row names it above. */
function card(item: TabSwitcherItem, i: number, spaceDot: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card';
  el.setAttribute('role', 'option');
  el.dataset.tabId = String(item.id);
  el.dataset.url = item.url;
  const preview = document.createElement('div');
  preview.className = 'preview';
  const placeholder = document.createElement('div');
  placeholder.className = 'placeholder';
  const badge = document.createElement('div');
  badge.className = 'badge';
  const bigIcon = document.createElement('img');
  bigIcon.alt = '';
  bigIcon.src = faviconUrl(item.url);
  badge.append(bigIcon);
  const hostEl = document.createElement('div');
  hostEl.className = 'host';
  hostEl.textContent = shortHost(item.url);
  placeholder.append(badge, hostEl);
  const digit = document.createElement('span');
  digit.className = 'digit';
  digit.textContent = String(i + 1);
  preview.append(placeholder, digit);
  if (spaceDot && item.spaceColor) {
    const dot = document.createElement('span');
    dot.className = 'space-dot';
    dot.style.background = item.spaceColor;
    preview.append(dot);
  }
  const caption = document.createElement('div');
  caption.className = 'caption';
  const icon = document.createElement('img');
  icon.alt = '';
  icon.src = faviconUrl(item.url);
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = item.title;
  caption.append(icon, title);
  el.append(preview, caption);
  fillPreview(el);
  return el;
}

/**
 * One card width for every row (see SWITCHER_LAYOUT): as large as lets every row fit across and
 * down in the room the panel has. The page frame keeps the panel within 96% × 88% of the page;
 * the window was sized for this grid. Past the smallest size the grid scrolls.
 */
function fitCardWidth(rows: TabSwitcherRow[]): void {
  const shown = rows.filter((r) => r.items.length > 0);
  const most = Math.max(1, ...shown.map((r) => r.items.length));
  const room =
    surface === 'frame'
      ? { width: Math.min(window.innerWidth * 0.96, 1800), height: window.innerHeight * 0.88 }
      : { width: window.innerWidth, height: window.innerHeight };
  const width = fitSwitcherCard(most, shown.length, room);
  const root = document.documentElement.style;
  root.setProperty('--card-w', `${width}px`);
  root.setProperty('--card-h', `${switcherCardHeight(width)}px`);
}

/** The tabs on screen, row by row: a new list is drawn only when it changes. */
let drawn = '';
let drawnRows: TabSwitcherRow[] = [];
window.addEventListener('resize', () => {
  if (drawnRows.length > 0) fitCardWidth(drawnRows);
  updateFade();
});

/** Fades the side where the grid goes on past the panel, so cards cut off read as more to see. */
function updateFade(): void {
  const left = listEl.scrollLeft > 1;
  const right = listEl.scrollLeft + listEl.clientWidth < listEl.scrollWidth - 1;
  const edge = 56;
  listEl.style.maskImage =
    left || right
      ? `linear-gradient(to right, ${left ? 'transparent' : '#000'}, #000 ${edge}px, #000 calc(100% - ${edge}px), ${right ? 'transparent' : '#000'})`
      : '';
}
listEl.addEventListener('scroll', updateFade, { passive: true });

function select(selectedRow: number, selectedCol: number): void {
  listEl.querySelectorAll<HTMLElement>('.row').forEach((rowEl) => {
    const r = Number(rowEl.dataset.row);
    rowEl.classList.toggle('active', r === selectedRow);
    rowEl.querySelectorAll<HTMLElement>('.card').forEach((el, i) => {
      const selected = r === selectedRow && i === selectedCol;
      el.classList.toggle('selected', selected);
      el.setAttribute('aria-selected', String(selected));
    });
  });
  listEl.querySelector('.card.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  updateFade();
}

function render(rows: TabSwitcherRow[], selectedRow: number, selectedCol: number): void {
  const signature = JSON.stringify(rows.map((r) => r.items.map((t) => [t.id, t.url, t.title])));
  if (signature !== drawn) {
    drawn = signature;
    drawnRows = rows;
    fitCardWidth(rows);
    listEl.replaceChildren();
    rows.forEach((row, r) => {
      if (row.items.length === 0) return;
      const rowEl = document.createElement('div');
      rowEl.className = `row ${row.kind}`;
      rowEl.dataset.row = String(r);
      rowEl.setAttribute('role', 'group');
      const head = document.createElement('div');
      head.className = row.current ? 'row-head current' : 'row-head';
      if (row.color) {
        const dot = document.createElement('span');
        dot.className = 'label-dot';
        dot.style.background = row.color;
        head.append(dot);
      }
      const name = document.createElement('span');
      name.className = 'label-name';
      name.textContent = row.kind === 'recent' ? (ja ? '最近' : 'Recent') : row.title;
      head.append(name);
      rowEl.setAttribute('aria-label', name.textContent ?? '');
      const cards = document.createElement('div');
      cards.className = 'cards';
      row.items.forEach((item, i) => {
        const el = card(item, i, row.kind === 'recent');
        const pick = (e: Event) => {
          e.stopPropagation();
          sendInput({ type: 'pickAt', row: r, index: i });
        };
        el.addEventListener('click', pick);
        // ⌃ is what holds the switcher open, and on a Mac ⌃+click arrives as a right click.
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (e.ctrlKey) pick(e);
        });
        cards.append(el);
      });
      rowEl.append(head, cards);
      listEl.append(rowEl);
    });
    void loadPreviews(rows);
  }
  select(selectedRow, selectedCol);
}

port.onMessage.addListener((msg: SwitcherToView) => {
  if (msg?.type === 'frameClick' && surface === 'frame' && rendered && !closed) {
    const hit = document.elementFromPoint(msg.x * innerWidth, msg.y * innerHeight);
    const card = hit?.closest<HTMLElement>('.card');
    if (card) card.click();
    else if (hit && !panelEl.contains(hit)) sendInput({ type: 'cancel' });
    return;
  }
  if (msg?.type !== 'render') return;
  if (msg.accentHex) {
    document.documentElement.style.setProperty('--accent', msg.accentHex);
    document.documentElement.style.setProperty('--accent-bg', `${msg.accentHex}38`);
  }
  render(msg.rows, msg.row, msg.col);
  if (!rendered) {
    rendered = true;
    tellParent(FRAME_MESSAGE.switcherReady);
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
