import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Favorite } from '../../core/types';
import {
  moveFavoriteCommandIndex,
  pulseReorderHaptic,
  reorderToSlot,
  slotIndexInGrid,
} from '../components/favorite-reorder';

const HOLD_THRESHOLD_PX = 5;

export interface HeldFavorite {
  pointerId: number;
  id: string;
  from: number;
  slot: number;
  active: boolean;
  startX: number;
  startY: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface UseFavoriteReorderOptions {
  favorites: Favorite[];
  columns: number;
  gridRef: RefObject<HTMLDivElement | null>;
  onCommitReorder: (favoriteId: string, targetIndex: number) => void;
  onGestureLock?: (locked: boolean) => void;
}

/**
 * Pointer-based hold-to-reorder for the Favorites grid with FLIP tile animation,
 * Escape cancellation, and hover-sidebar gesture locking.
 */
export function useFavoriteReorder({
  favorites,
  columns,
  gridRef,
  onCommitReorder,
  onGestureLock,
}: UseFavoriteReorderOptions) {
  const [held, setHeld] = useState<HeldFavorite | null>(null);
  const heldRef = useRef<HeldFavorite | null>(null);
  const favoritesRef = useRef(favorites);
  const columnsRef = useRef(columns);
  const suppressClickRef = useRef(false);
  const prevRectsRef = useRef(new Map<string, DOMRect>());
  const stopTrackingRef = useRef<(() => void) | null>(null);
  const onCommitRef = useRef(onCommitReorder);
  const onGestureLockRef = useRef(onGestureLock);

  favoritesRef.current = favorites;
  columnsRef.current = columns;
  onCommitRef.current = onCommitReorder;
  onGestureLockRef.current = onGestureLock;

  const order = held?.active === true ? reorderToSlot(favorites, held.from, held.slot) : favorites;
  const orderKey = order.map((fav) => fav.id).join('\0');

  const commitHeld = (next: HeldFavorite | null) => {
    heldRef.current = next;
    setHeld(next);
  };

  const endHold = (commit: boolean) => {
    const current = heldRef.current;
    if (!current) return;
    stopTrackingRef.current?.();
    commitHeld(null);
    onGestureLockRef.current?.(false);
    if (current.active) suppressClickRef.current = true;
    if (!commit || !current.active || current.slot === current.from) return;
    onCommitRef.current(current.id, moveFavoriteCommandIndex(current.from, current.slot));
  };

  const endHoldRef = useRef(endHold);
  endHoldRef.current = endHold;

  // FLIP animation so displaced tiles glide into their new slots while dragging
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const nodes = [...grid.querySelectorAll<HTMLElement>('[data-fav-id]')];
    for (const node of nodes) {
      for (const animation of node.getAnimations()) animation.cancel();
    }
    const prev = prevRectsRef.current;
    const next = new Map<string, DOMRect>();
    for (const node of nodes) {
      const id = node.dataset.favId ?? '';
      const rect = node.getBoundingClientRect();
      next.set(id, rect);
      const old = prev.get(id);
      if (!old || id === heldRef.current?.id) continue;
      const dx = old.left - rect.left;
      const dy = old.top - rect.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      node.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
        { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    prevRectsRef.current = next;
  }, [orderKey, gridRef]);

  const trackHold = (pointerId: number) => {
    stopTrackingRef.current?.();
    const onMove = (event: PointerEvent) => {
      const current = heldRef.current;
      if (!current || event.pointerId !== pointerId) return;
      const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      const active = current.active || distance >= HOLD_THRESHOLD_PX;
      let slot = current.slot;
      const grid = gridRef.current;
      const sample = grid?.querySelector<HTMLElement>('[data-fav-id]');
      if (active && grid && sample) {
        const gridRect = grid.getBoundingClientRect();
        const style = getComputedStyle(grid);
        slot = slotIndexInGrid(
          gridRect,
          { width: sample.offsetWidth, height: sample.offsetHeight },
          Number.parseFloat(style.columnGap) || 0,
          Number.parseFloat(style.rowGap) || 0,
          columnsRef.current,
          favoritesRef.current.length,
          event.clientX,
          event.clientY,
        );
      }
      if (active && !current.active) onGestureLockRef.current?.(true);
      if (active && slot !== current.slot && (current.active || slot !== current.from)) {
        pulseReorderHaptic();
      }
      commitHeld({
        ...current,
        x: event.clientX,
        y: event.clientY,
        active,
        slot: active ? slot : current.slot,
      });
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      stopTrackingRef.current?.();
      endHoldRef.current(event.type !== 'pointercancel');
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    stopTrackingRef.current = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      stopTrackingRef.current = null;
    };
  };

  useEffect(() => () => stopTrackingRef.current?.(), []);

  useEffect(() => {
    if (!held) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') endHoldRef.current(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [held]);

  const startHold = (e: React.PointerEvent<HTMLButtonElement>, favId: string) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const from = favoritesRef.current.findIndex((item) => item.id === favId);
    if (from < 0) return;
    commitHeld({
      pointerId: e.pointerId,
      id: favId,
      from,
      slot: from,
      active: false,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      width: rect.width,
      height: rect.height,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
    trackHold(e.pointerId);
  };

  const consumeSuppressedClick = () => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    return true;
  };

  const isHoldingActive = () => heldRef.current?.active === true;

  return {
    held,
    order,
    startHold,
    consumeSuppressedClick,
    isHoldingActive,
  };
}
