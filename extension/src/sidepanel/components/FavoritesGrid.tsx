import { Plus, VolumeX, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Favorite, LiveTab } from '../../core/types';
import { useT } from '../i18n';
import {
  moveFavoriteCommandIndex,
  pulseReorderHaptic,
  reorderToSlot,
  slotIndexInGrid,
} from './favorite-reorder';
import { Favicon } from './Favicon';

export const DRAG_MIME = 'application/x-arcline-drag';

export type DragPayload =
  | { kind: 'favorite'; id: string }
  | { kind: 'pin'; id: string }
  | { kind: 'folder'; id: string }
  | { kind: 'tab'; tabId: number };

export function readDragPayload(dt: DataTransfer): DragPayload | null {
  try {
    const raw = dt.getData(DRAG_MIME);
    if (!raw) return null;
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

interface FavoritesGridProps {
  favorites: Favorite[];
  tabs: Map<number, LiveTab>;
  activeTabId?: number;
  onOpen: (favoriteId: string) => void;
  onUnload: (favoriteId: string) => void;
  onToggleMute: (tabId: number) => void;
  onAddActiveTab: () => void;
  onDropPayload: (payload: DragPayload, targetIndex?: number) => void;
  onContextMenu: (e: React.MouseEvent, fav: Favorite) => void;
  /** Keeps the hover sidebar open while a favorite is held. */
  onGestureLock?: (locked: boolean) => void;
}

const HOLD_THRESHOLD_PX = 5;

interface HeldFavorite {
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

export function FavoritesGrid({
  favorites,
  tabs,
  activeTabId,
  onOpen,
  onUnload,
  onToggleMute,
  onAddActiveTab,
  onDropPayload,
  onContextMenu,
  onGestureLock,
}: FavoritesGridProps) {
  const t = useT();
  const [gridDragOver, setGridDragOver] = useState(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [held, setHeld] = useState<HeldFavorite | null>(null);
  const heldRef = useRef<HeldFavorite | null>(null);
  const favoritesRef = useRef(favorites);
  const suppressClickRef = useRef(false);
  const prevRectsRef = useRef(new Map<string, DOMRect>());
  const sectionRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const stopTrackingRef = useRef<(() => void) | null>(null);
  const [maxCols, setMaxCols] = useState(4);
  favoritesRef.current = favorites;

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
    onGestureLock?.(false);
    if (current.active) suppressClickRef.current = true;
    if (!commit || !current.active || current.slot === current.from) return;
    onDropPayload(
      { kind: 'favorite', id: current.id },
      moveFavoriteCommandIndex(current.from, current.slot),
    );
  };

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateCols = (width: number) => {
      // Inner grid width (subtracting horizontal px-3 = 24px padding); ~60px per tile + 8px gap
      const inner = Math.max(0, width - 24);
      const next = Math.max(2, Math.min(8, Math.floor((inner + 8) / 64)));
      setMaxCols(next);
    };
    updateCols(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) updateCols(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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
  }, [orderKey]);

  const endHoldRef = useRef(endHold);
  endHoldRef.current = endHold;
  const onGestureLockRef = useRef(onGestureLock);
  onGestureLockRef.current = onGestureLock;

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
          columns,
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

  // Responsive Arc tile grid: adapts columns smoothly as sidebar/window width changes
  const columns = favorites.length === 0 ? 1 : Math.min(maxCols, Math.max(2, favorites.length));
  const heldFav = held ? favorites.find((fav) => fav.id === held.id) : undefined;
  const heldLive = heldFav?.tabId !== undefined ? tabs.get(heldFav.tabId) : undefined;

  return (
    <section
      ref={sectionRef}
      aria-label={t('sidebar.favorites.label')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
        e.preventDefault();
        setGridDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setGridDragOver(false);
          setDropIndex(null);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setGridDragOver(false);
        const idx = dropIndex ?? undefined;
        setDropIndex(null);
        const payload = readDragPayload(e.dataTransfer);
        if (payload) onDropPayload(payload, idx);
      }}
      className="shrink-0 px-3 pt-1 pb-2"
      style={{ cursor: held?.active ? 'grabbing' : undefined }}
    >
      <div
        ref={gridRef}
        className="grid gap-2 rounded-xl transition-all duration-150"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          outline: gridDragOver ? '1.5px dashed var(--accent)' : 'none',
          outlineOffset: '3px',
          backgroundColor: gridDragOver
            ? 'color-mix(in oklch, var(--accent) 8%, transparent)'
            : undefined,
        }}
      >
        {order.map((fav, index) => {
          const live = fav.tabId !== undefined ? tabs.get(fav.tabId) : undefined;
          const isActive = fav.tabId !== undefined && fav.tabId === activeTabId;
          const isOpen = live !== undefined;
          const isPlaying = Boolean(live?.audible && !live.muted);
          const isMuted = Boolean(live?.muted);
          const isLoading = live?.status === 'loading';
          const isHeld = held?.active === true && held.id === fav.id;

          return (
            <div
              key={fav.id}
              data-fav-id={fav.id}
              className="group/tile relative"
              style={{ visibility: isHeld ? 'hidden' : undefined }}
            >
              <button
                type="button"
                title={live ? `${live.title}\n${live.url}` : `${fav.title}\n${fav.url}`}
                aria-label={fav.title}
                aria-current={isActive ? 'page' : undefined}
                aria-grabbed={isHeld || undefined}
                onClick={() => {
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  onOpen(fav.id);
                }}
                onAuxClick={(e) => {
                  if (e.button === 1 && isOpen) {
                    e.preventDefault();
                    onUnload(fav.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (heldRef.current?.active) return;
                  onContextMenu(e, fav);
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const from = favoritesRef.current.findIndex((item) => item.id === fav.id);
                  if (from < 0) return;
                  commitHeld({
                    pointerId: e.pointerId,
                    id: fav.id,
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
                }}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
                  e.preventDefault();
                  setDropIndex(index);
                }}
                className="relative grid h-12 w-full touch-none place-items-center rounded-[12px] transition-[background-color,box-shadow,transform] duration-120 active:scale-[0.95] cursor-grab focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                style={{
                  backgroundColor: isActive ? 'var(--tile-active)' : 'var(--tile)',
                  boxShadow:
                    dropIndex === index
                      ? 'inset 0 0 0 2px var(--accent), 0 0 0 2px color-mix(in oklch, var(--accent) 28%, transparent)'
                      : isActive
                        ? 'inset 0 0 0 1px rgb(255 255 255 / 0.28), 0 2px 8px rgb(0 0 0 / 0.12)'
                        : 'none',
                  transform: dropIndex === index ? 'scale(1.03)' : undefined,
                }}
                onMouseEnter={(e) => {
                  if (!isActive) e.currentTarget.style.backgroundColor = 'var(--tile-hover)';
                }}
                onMouseLeave={(e) => {
                  if (!isActive) e.currentTarget.style.backgroundColor = 'var(--tile)';
                }}
              >
                <span className="relative grid place-items-center">
                  <Favicon
                    url={live?.url || fav.url}
                    favIconUrl={live?.favIconUrl}
                    title={fav.title}
                    size={20}
                  />
                  {isLoading && <span aria-hidden="true" className="arcline-loading-ring" />}
                </span>

                {isOpen && !isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full"
                    style={{ backgroundColor: 'var(--ink-muted)', opacity: 0.55 }}
                  />
                )}
              </button>

              {(isPlaying || isMuted) && fav.tabId !== undefined && (
                <button
                  type="button"
                  title={isMuted ? t('sidebar.tab.unmute') : t('sidebar.tab.mute')}
                  aria-label={t(
                    isMuted ? 'sidebar.favorites.unmuteLabel' : 'sidebar.favorites.muteLabel',
                    {
                      title: fav.title,
                    },
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (fav.tabId !== undefined) onToggleMute(fav.tabId);
                  }}
                  className="absolute right-1 bottom-1 flex h-4 w-4 items-center justify-center rounded-full transition-transform hover:scale-110 cursor-pointer"
                  style={{
                    backgroundColor: 'color-mix(in oklch, var(--menu) 85%, transparent)',
                    color: 'var(--ink)',
                  }}
                >
                  {isMuted ? (
                    <VolumeX size={10} strokeWidth={2.2} />
                  ) : (
                    <span className="arcline-eq" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  )}
                </button>
              )}

              {isOpen && (
                <button
                  type="button"
                  title={t('sidebar.favorites.closeTabTitle')}
                  aria-label={t('sidebar.favorites.closeTabLabel', { title: fav.title })}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnload(fav.id);
                  }}
                  className="pointer-events-none absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full opacity-0 transition-all duration-120 hover:scale-110 group-hover/tile:pointer-events-auto group-hover/tile:opacity-100 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--menu)',
                    color: 'var(--ink-muted)',
                    boxShadow: '0 2px 6px rgb(0 0 0 / 0.25)',
                  }}
                >
                  <X size={10} strokeWidth={2.5} />
                </button>
              )}
            </div>
          );
        })}

        {favorites.length === 0 && (
          <button
            type="button"
            onClick={onAddActiveTab}
            className="col-span-full flex h-11 items-center justify-center gap-1.5 rounded-[12px] border border-dashed text-[12px] transition-colors hover:bg-[var(--hover)] cursor-pointer"
            style={{
              borderColor: 'var(--rule)',
              color: 'var(--ink-muted)',
            }}
          >
            <Plus size={14} />
            <span>{t('sidebar.favorites.addTitle')}</span>
          </button>
        )}
      </div>
      {held?.active && heldFav && (
        <div
          className="pointer-events-none fixed z-50"
          style={{
            left: held.x - held.width / 2,
            top: held.y - held.height / 2,
            width: held.width,
            height: held.height,
          }}
        >
          <div
            key={held.slot}
            className="arcline-fav-lift grid h-full w-full place-items-center rounded-[12px]"
            style={{
              backgroundColor: 'var(--tile-active)',
              boxShadow: '0 14px 32px rgb(0 0 0 / 0.34), inset 0 0 0 1px rgb(255 255 255 / 0.32)',
            }}
          >
            <Favicon
              url={heldLive?.url || heldFav.url}
              favIconUrl={heldLive?.favIconUrl}
              title={heldFav.title}
              size={20}
            />
          </div>
        </div>
      )}
    </section>
  );
}
