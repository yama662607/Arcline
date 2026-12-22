import { type RefObject, useEffect, useRef } from 'react';
import { isImeComposing } from '../core/ime';

export interface DismissLayer {
  /** Whether this layer is currently open. */
  open: boolean;
  /** Clicks inside any of these elements do not dismiss the layer. */
  insideRefs: readonly RefObject<HTMLElement | null>[];
  onDismiss: () => void;
  /** Dismiss on a pointerdown outside `insideRefs` (default true). */
  outsideClick?: boolean;
  /** Dismiss on Escape. */
  escape?: boolean;
  /** Escape handler when it differs from the outside-click one (defaults to `onDismiss`). */
  onEscape?: () => void;
  /** Leave Escape to a focused text input (the Command Bar input runs its own priorities). */
  escapeYieldsToInputs?: boolean;
}

/**
 * Outside-click and Escape dismissal for a stack of layers, topmost first. Only the first open
 * layer reacts, so e.g. Esc closes the wallpaper popover before it closes the Command Bar.
 *
 * Escape priority on the start page (single source of truth):
 *  1. Help panel open            → close help                (Command Bar input)
 *  2. Query or site chip present → clear it                  (Command Bar input)
 *  3. Wallpaper popover open     → close popover             (this hook, capture phase)
 *  4. Otherwise                  → close per StartPageMode   (input, or this hook when unfocused)
 */
export function useDismissLayers(layers: readonly DismissLayer[]): void {
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const anyOpen = layers.some((l) => l.open);

  useEffect(() => {
    if (!anyOpen) return;
    const top = () => layersRef.current.find((l) => l.open);
    const onPointerDown = (e: PointerEvent) => {
      const layer = top();
      if (!layer || layer.outsideClick === false) return;
      const target = e.target as Node;
      if (layer.insideRefs.some((ref) => ref.current?.contains(target))) return;
      layer.onDismiss();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isImeComposing(e)) return;
      const layer = top();
      if (!layer?.escape) return;
      if (layer.escapeYieldsToInputs && e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      e.stopPropagation();
      (layer.onEscape ?? layer.onDismiss)();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anyOpen]);
}
