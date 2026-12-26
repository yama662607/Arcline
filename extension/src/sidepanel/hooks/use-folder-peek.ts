import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PinnedFolder, PinnedNode } from '../../core/types';
import { findPinnedFolder } from '../components/folder-peek';

/** Dwell on a folder row before its preview opens. */
const OPEN_DELAY_MS = 160;
/** Dwell on another folder row before an open preview switches to it (lets the pointer cross rows diagonally). */
const SWITCH_DELAY_MS = 90;
/** Time off both the folder row and the preview before the preview starts closing (crosses the gap between them). */
const CLOSE_DELAY_MS = 140;
/** Matches `arcline-peek-out` in styles.css. */
const CLOSE_ANIMATION_MS = 110;

/**
 * Window event the overlay host relays when the pointer moves from the sidebar onto the page. The
 * out-of-process iframe receives no pointerout of its own in that case.
 */
export const POINTER_LEFT_SIDEBAR_EVENT = 'arcline:pointer-left-sidebar';

export interface FolderHoverApi {
  peekId: string | null;
  close: () => void;
}

export interface FolderPeekState {
  id: string;
  /** Top of the folder row, in the coordinates the preview is drawn in. */
  top: number;
  closing: boolean;
}

type Zone =
  | { kind: 'folder'; id: string; row: HTMLElement }
  | { kind: 'peek' }
  | { kind: 'elsewhere' };

type Pending = { kind: 'open' | 'switch'; id: string } | { kind: 'close' } | null;

function zoneAt(target: EventTarget | null): Zone {
  if (!(target instanceof Element)) return { kind: 'elsewhere' };
  if (target.closest('[data-folder-peek]')) return { kind: 'peek' };
  const row = target.closest<HTMLElement>('[data-folder-row]');
  const id = row?.dataset.folderRow;
  return row && id ? { kind: 'folder', id, row } : { kind: 'elsewhere' };
}

export interface FolderPeekOptions {
  nodes: PinnedNode[];
  onPeekActive?: (active: boolean) => void;
  disabled?: boolean;
  /** Offset from the sidebar shell's top to the preview's coordinate origin (the overlay stage inset). */
  originTop: number;
  /** Checked before a preview opens from hover; false where it would not fit. */
  canOpen?: () => boolean;
}

/**
 * Hover-to-peek lifecycle for folder rows. One document-level `pointerover` listener reads the
 * element under the pointer, so every decision uses where the pointer is now, never a remembered
 * position. Rows opt in with `data-folder-row="<folder id>"`; the preview marks itself `data-folder-peek`.
 */
export function useFolderPeek({
  nodes,
  onPeekActive,
  disabled = false,
  originTop,
  canOpen,
}: FolderPeekOptions) {
  const [peek, setPeek] = useState<FolderPeekState | null>(null);
  const peekRef = useRef(peek);
  const pendingRef = useRef<Pending>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const originTopRef = useRef(originTop);
  originTopRef.current = originTop;
  const canOpenRef = useRef(canOpen);
  canOpenRef.current = canOpen;

  const commit = useCallback((next: FolderPeekState | null) => {
    peekRef.current = next;
    setPeek(next);
  }, []);

  const cancelPending = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = undefined;
    pendingRef.current = null;
  }, []);

  const schedule = useCallback((pending: NonNullable<Pending>, ms: number, run: () => void) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingRef.current = pending;
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      pendingRef.current = null;
      run();
    }, ms);
  }, []);

  const closePeek = useCallback(() => {
    cancelPending();
    commit(null);
  }, [cancelPending, commit]);

  const showPeek = useCallback(
    (folder: PinnedFolder, top: number) => {
      cancelPending();
      if (disabledRef.current) return;
      commit({ id: folder.id, top, closing: false });
    },
    [cancelPending, commit],
  );

  const beginClose = useCallback(() => {
    const current = peekRef.current;
    if (!current || current.closing) return;
    commit({ ...current, closing: true });
    schedule({ kind: 'close' }, CLOSE_ANIMATION_MS, () => commit(null));
  }, [commit, schedule]);

  const onZone = useCallback(
    (target: Zone) => {
      if (disabledRef.current) return;
      let zone = target;
      const current = peekRef.current;
      const pending = pendingRef.current;

      if (zone.kind === 'peek') {
        cancelPending();
        if (current?.closing) commit({ ...current, closing: false });
        return;
      }

      if (zone.kind === 'folder' && canOpenRef.current && !canOpenRef.current()) {
        zone = { kind: 'elsewhere' };
      }

      if (zone.kind === 'folder') {
        if (current?.id === zone.id) {
          cancelPending();
          if (current.closing) commit({ ...current, closing: false });
          return;
        }
        if (pending && pending.kind !== 'close' && pending.id === zone.id) return;
        const { id, row } = zone;
        schedule(
          { kind: current ? 'switch' : 'open', id },
          current ? SWITCH_DELAY_MS : OPEN_DELAY_MS,
          () => {
            if (disabledRef.current || !row.isConnected || canOpenRef.current?.() === false) return;
            // Measured when the preview opens, so a scroll during the delay cannot misplace it.
            const shell = row.closest('.arcline-shell');
            const top =
              row.getBoundingClientRect().top -
              (shell?.getBoundingClientRect().top ?? 0) +
              originTopRef.current;
            commit({ id, top, closing: false });
          },
        );
        return;
      }

      if (pending?.kind === 'open' || pending?.kind === 'switch') cancelPending();
      if (!current || pendingRef.current !== null) return;
      if (current.closing) {
        // A cancelled switch left the preview mid-fade: finish closing it.
        schedule({ kind: 'close' }, CLOSE_ANIMATION_MS, () => commit(null));
      } else {
        schedule({ kind: 'close' }, CLOSE_DELAY_MS, beginClose);
      }
    },
    [beginClose, cancelPending, commit, schedule],
  );

  useEffect(() => {
    // After the pointer leaves, Chromium still fires pointerover here for its last position inside
    // this document whenever the rows under that spot change (a search clears, a tab opens). Those
    // must not open a preview, so hover counts again only after a real move inside.
    let away = false;
    let lastScreenX: number | undefined;
    let lastScreenY: number | undefined;
    const leave = () => {
      away = true;
      onZone({ kind: 'elsewhere' });
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || away) return;
      onZone(zoneAt(event.target));
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      // Chromium resets movement on entry to an out-of-process frame. Use screen
      // coordinates too: expanding the stage moves the frame under a resting pointer.
      const moved = event.screenX !== lastScreenX || event.screenY !== lastScreenY;
      lastScreenX = event.screenX;
      lastScreenY = event.screenY;
      if (!away || (!moved && !event.movementX && !event.movementY)) return;
      away = false;
      onZone(zoneAt(event.target));
    };
    // relatedTarget is null when the pointer leaves this document (the browser's Side Panel). The
    // overlay iframe does not get this for moves onto the page; the host relays those instead.
    const onOut = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.relatedTarget !== null) return;
      leave();
    };
    // The preview is pinned to where its row was; once the list scrolls it would point at another row.
    const onScroll = (event: Event) => {
      if (!peekRef.current) return;
      if (event.target instanceof Element && event.target.closest('[data-folder-peek]')) return;
      closePeek();
    };
    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener(POINTER_LEFT_SIDEBAR_EVENT, leave);
    return () => {
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener(POINTER_LEFT_SIDEBAR_EVENT, leave);
    };
  }, [onZone, closePeek]);

  useLayoutEffect(() => {
    const check = () => {
      if ((peekRef.current || pendingRef.current) && canOpen?.() === false) closePeek();
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [canOpen, closePeek]);

  useEffect(() => {
    if (disabled) closePeek();
  }, [disabled, closePeek]);

  useEffect(() => {
    onPeekActive?.(peek !== null);
  }, [peek, onPeekActive]);

  // The tree unmounts while a search query is shown; the open preview goes with it.
  useEffect(() => () => onPeekActive?.(false), [onPeekActive]);

  useEffect(() => {
    if (peek && !findPinnedFolder(nodes, peek.id)) closePeek();
  }, [nodes, peek, closePeek]);

  useEffect(() => cancelPending, [cancelPending]);

  const peekFolder = peek ? findPinnedFolder(nodes, peek.id) : null;
  const hoverApi = useMemo<FolderHoverApi>(
    () => ({ peekId: peek?.id ?? null, close: closePeek }),
    [peek?.id, closePeek],
  );

  return { peek, peekFolder, hoverApi, showPeek, closePeek };
}
