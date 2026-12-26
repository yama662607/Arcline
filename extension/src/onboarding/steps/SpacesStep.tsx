import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { STORAGE_KEYS, storage } from '../../shared/storage';
import { debugWarn } from '../../shared/debug-log';
import { spaceFolders } from '../../core/snapshot';
import { useT } from '../../shared/i18n';
import { ONBOARDING_SPACES_KEY } from '../progress';
import { StepLayout } from '../../shared/ui';
import type { StepProps } from './types';

/** What was done, kept for this window across Back/Next and reloads (session storage). */
interface SavedPractice {
  windowId: number;
  count: number;
  active: string;
  left: boolean;
  made: boolean;
}

/** The saved practice for this window, unless the Space it started in has gone since. */
async function readSaved(windowId: number, view: SpacesView): Promise<SavedPractice | null> {
  const res = await chrome.storage.session.get(ONBOARDING_SPACES_KEY);
  const saved = res[ONBOARDING_SPACES_KEY] as Partial<SavedPractice> | undefined;
  if (
    saved?.windowId !== windowId ||
    typeof saved.count !== 'number' ||
    typeof saved.active !== 'string' ||
    !view.spaces.some((s) => s.id === saved.active)
  ) {
    return null;
  }
  return { ...(saved as SavedPractice), left: saved.left === true, made: saved.made === true };
}

interface SpacesView {
  spaces: { id: string; title: string }[];
  /** The Space this guide's window is showing. */
  active: string;
}

async function readSpaces(windowId: number): Promise<SpacesView | null> {
  const ids = await storage.getRootIds();
  if (!ids) return null;
  const [root] = await chrome.bookmarks.getSubTree(ids.rootId);
  if (!root) return null;
  const spaces = spaceFolders(root, ids.favoritesId).map((s) => ({ id: s.id, title: s.title }));
  const chosen = (await storage.getActiveSpaces())[windowId];
  // The same fallback as the Service Worker: an unknown or missing choice means the first Space.
  const active = spaces.some((s) => s.id === chosen) ? (chosen ?? '') : (spaces[0]?.id ?? '');
  return { spaces, active };
}

export async function countSpaces(): Promise<number> {
  const ids = await storage.getRootIds();
  if (!ids) return 0;
  const [root] = await chrome.bookmarks.getSubTree(ids.rootId);
  return root ? spaceFolders(root, ids.favoritesId).length : 0;
}

/**
 * What the user has really done with Spaces since this step opened: made one (a new Space opens
 * as soon as it is made), left the Space they started in, and come back to it.
 */
function useSpacesPractice() {
  const [view, setView] = useState<SpacesView | null>(null);
  const start = useRef<{ count: number; active: string } | null>(null);
  const [left, setLeft] = useState(false);
  // Sticky: deleting the new Space again does not undo having made one.
  const [made, setMade] = useState(false);
  const [ownWindow, setOwnWindow] = useState<number | null>(null);

  // Remember the practice for this window, so Back/Next or a reload does not start it over.
  useEffect(() => {
    const first = start.current;
    if (ownWindow === null || !first || view === null) return;
    const saved: SavedPractice = { windowId: ownWindow, ...first, left, made };
    chrome.storage.session
      .set({ [ONBOARDING_SPACES_KEY]: saved })
      .catch(debugWarn('onboarding: save spaces practice'));
  }, [ownWindow, view, left, made]);

  useEffect(() => {
    let windowId: number | undefined;
    let alive = true;
    // Reads overlap (a new Space fires a bookmark event, then its switch a storage one); only the
    // latest may land, or an older read could show the starting Space again and tick "back".
    let latest = 0;
    const refresh = () => {
      if (windowId === undefined) return;
      const seq = ++latest;
      readSpaces(windowId)
        .then((next) => {
          if (!alive || !next || seq !== latest) return;
          start.current ??= { count: next.spaces.length, active: next.active };
          if (next.active !== start.current.active) setLeft(true);
          if (next.spaces.length > start.current.count) setMade(true);
          setView(next);
        })
        .catch(debugWarn('onboarding: read spaces'));
    };
    chrome.tabs
      .getCurrent()
      .then(async (tab) => {
        windowId = tab?.windowId;
        if (windowId === undefined) return;
        const now = await readSpaces(windowId).catch(() => null);
        const saved = now ? await readSaved(windowId, now).catch(() => null) : null;
        if (!alive) return;
        if (saved) {
          start.current = { count: saved.count, active: saved.active };
          setLeft(saved.left);
          setMade(saved.made);
        }
        setOwnWindow(windowId);
        refresh();
      })
      .catch(debugWarn('onboarding: own tab'));
    const onSession = (changes: Record<string, unknown>) => {
      if (STORAGE_KEYS.activeSpaces in changes) refresh();
    };
    chrome.bookmarks.onCreated.addListener(refresh);
    chrome.bookmarks.onRemoved.addListener(refresh);
    chrome.bookmarks.onChanged.addListener(refresh);
    chrome.storage.session.onChanged.addListener(onSession);
    return () => {
      alive = false;
      chrome.bookmarks.onCreated.removeListener(refresh);
      chrome.bookmarks.onRemoved.removeListener(refresh);
      chrome.bookmarks.onChanged.removeListener(refresh);
      chrome.storage.session.onChanged.removeListener(onSession);
    };
  }, []);

  const first = start.current;
  const home = view?.spaces.find((s) => s.id === first?.active)?.title ?? view?.spaces[0]?.title;
  /** Only one Space when the step opened: the practice starts by making one. */
  const makeOne = (first?.count ?? 0) < 2;
  const firstDone = makeOne ? made : left;
  return {
    ready: view !== null && first !== null,
    makeOne,
    firstDone,
    // In order: coming back counts only after the first row is done.
    back: firstDone && left && view?.active === first?.active,
    home: home ?? '',
  };
}

function Row({ n, done, text }: { n: number; done: boolean; text: string }) {
  return (
    <li className="onb-setup-row" data-done={done || undefined}>
      {done ? (
        <span className="onb-num onb-num-done" aria-hidden="true">
          <Check size={14} strokeWidth={3} />
        </span>
      ) : (
        <span className="onb-num">{n}</span>
      )}
      <span className="onb-setup-text">{text}</span>
    </li>
  );
}

export function SpacesStep({ headingRef }: StepProps) {
  const t = useT();
  const p = useSpacesPractice();

  return (
    <StepLayout
      title={t('onboarding.spaces.title')}
      // Held until the first read: an Arc user would otherwise glimpse the one-Space wording.
      subtitle={
        p.ready
          ? t(p.makeOne ? 'onboarding.spaces.subtitle' : 'onboarding.spaces.subtitleMany')
          : undefined
      }
      headingRef={headingRef}
    >
      <div className="onb-stack">
        {p.ready && (
          <ol className="onb-setup-list" data-testid="onboarding-spaces-practice">
            <Row
              n={1}
              done={p.firstDone}
              text={t(p.makeOne ? 'onboarding.spaces.make' : 'onboarding.spaces.leave')}
            />
            <Row n={2} done={p.back} text={t('onboarding.spaces.back', { name: p.home })} />
          </ol>
        )}
        {p.back ? (
          <p className="onb-edge-done" data-testid="onboarding-spaces-tried" aria-live="polite">
            <Check size={18} strokeWidth={2.8} aria-hidden="true" />
            <span>{t('onboarding.spaces.tried')}</span>
          </p>
        ) : (
          p.ready && (
            <p className="onb-hint onb-hint-narrow" data-testid="onboarding-spaces-hint">
              {/* Switching to a Space with no tabs shows that Space's page in front of this one. */}
              {!p.makeOne && (
                <>
                  {t('onboarding.spaces.away', { name: p.home })}
                  <br />
                </>
              )}
              {t('onboarding.spaces.pins')}
            </p>
          )
        )}
      </div>
    </StepLayout>
  );
}
