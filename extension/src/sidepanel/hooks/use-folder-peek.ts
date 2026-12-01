import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PinnedFolder, PinnedNode } from '../../core/types';
import { findPinnedFolder } from '../components/folder-peek';

const PEEK_OPEN_MS = 160;
const PEEK_CLOSE_MS = 110;
const PEEK_OPEN_GRACE_MS = 380;
const PEEK_SWITCH_GRACE_MS = 280;
const PEEK_HOLD_GRACE_MS = 200;

export interface FolderHoverApi {
  peekId: string | null;
  show: (folder: PinnedFolder, top: number) => void;
  leave: () => void;
  close: () => void;
}

export interface FolderPeekState {
  id: string;
  top: number;
  closing: boolean;
}

/**
 * Manages the hover-to-peek folder preview lifecycle: delayed open, grace periods
 * against flicker while the overlay stage expands, pointer hit-testing, and closing animation.
 */
export function useFolderPeek(
  nodes: PinnedNode[],
  onPeekActive?: (active: boolean) => void,
  disabled = false,
) {
  const [peek, setPeek] = useState<FolderPeekState | null>(null);
  const peekRef = useRef(peek);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const graceUntilRef = useRef(0);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  peekRef.current = peek;

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      lastPointRef.current = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener('pointermove', onMove, true);
    return () => window.removeEventListener('pointermove', onMove, true);
  }, []);

  const closePeek = useCallback(() => {
    if (openTimerRef.current) clearTimeout(openTimerRef.current);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    openTimerRef.current = undefined;
    closeTimerRef.current = undefined;
    peekRef.current = null;
    setPeek(null);
  }, []);

  const showPeek = useCallback((folder: PinnedFolder, top: number) => {
    if (disabledRef.current) return;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (openTimerRef.current) clearTimeout(openTimerRef.current);
    const current = peekRef.current;
    if (current && !current.closing && current.id === folder.id) return;
    const next: FolderPeekState = {
      id: folder.id,
      top: current && current.id === folder.id ? current.top : top,
      closing: false,
    };
    if (current) {
      graceUntilRef.current = Date.now() + PEEK_SWITCH_GRACE_MS;
      peekRef.current = next;
      setPeek(next);
      return;
    }
    openTimerRef.current = setTimeout(() => {
      if (disabledRef.current) return;
      graceUntilRef.current = Date.now() + PEEK_OPEN_GRACE_MS;
      peekRef.current = next;
      setPeek(next);
    }, PEEK_OPEN_MS);
  }, []);

  const leavePeek = useCallback(() => {
    if (openTimerRef.current) clearTimeout(openTimerRef.current);
    openTimerRef.current = undefined;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (!peekRef.current) return;
    if (Date.now() < graceUntilRef.current) {
      closeTimerRef.current = setTimeout(leavePeek, graceUntilRef.current - Date.now() + 16);
      return;
    }
    const point = lastPointRef.current;
    if (point) {
      const hit = document.elementFromPoint(point.x, point.y);
      if (hit?.closest('[data-folder-peek], [data-folder-row]')) return;
    }
    if (peekRef.current.closing) return;
    const closing = { ...peekRef.current, closing: true };
    peekRef.current = closing;
    setPeek(closing);
    closeTimerRef.current = setTimeout(() => {
      peekRef.current = null;
      setPeek(null);
    }, PEEK_CLOSE_MS);
  }, []);

  const holdPeek = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    const current = peekRef.current;
    if (!current?.closing) return;
    const next = { ...current, closing: false };
    graceUntilRef.current = Date.now() + PEEK_HOLD_GRACE_MS;
    peekRef.current = next;
    setPeek(next);
  }, []);

  useEffect(() => {
    if (disabled) closePeek();
  }, [disabled, closePeek]);

  useEffect(() => {
    onPeekActive?.(peek !== null);
  }, [peek, onPeekActive]);

  useEffect(() => {
    if (peek && !findPinnedFolder(nodes, peek.id)) setPeek(null);
  }, [nodes, peek]);

  useEffect(
    () => () => {
      if (openTimerRef.current) clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );

  const peekFolder = peek ? findPinnedFolder(nodes, peek.id) : null;
  const hoverApi = useMemo<FolderHoverApi>(
    () => ({
      peekId: peek?.id ?? null,
      show: showPeek,
      leave: leavePeek,
      close: closePeek,
    }),
    [peek?.id, showPeek, leavePeek, closePeek],
  );

  return {
    peek,
    peekFolder,
    hoverApi,
    showPeek,
    leavePeek,
    holdPeek,
    closePeek,
  };
}
