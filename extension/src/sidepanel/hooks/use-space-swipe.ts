import { type RefObject, useEffect, useRef, useState } from 'react';
import { SpaceSwipeMachine, type SpaceSwipeSnapshot } from '../../core/space-swipe';

const IDLE_SWIPE: SpaceSwipeSnapshot = {
  offset: 0,
  dragging: false,
  progress: 0,
  direction: 0,
};

function isInsideOverflowingHScroll(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const scroller = target.closest<HTMLElement>('.arcline-hscroll');
  if (!scroller) return false;
  return scroller.scrollWidth > scroller.clientWidth + 2;
}

export interface SpaceSwipeOptions {
  spaces: readonly { id: string }[];
  activeIndex: number;
  /** Menus, modals, rename or drag in progress. */
  locked: boolean;
  enabled: boolean;
  switchToSpace: (spaceId: string) => void;
  shellRef: RefObject<HTMLElement | null>;
  fallbackWidth: number;
}

/**
 * Two-finger horizontal trackpad Space swipe. Uses a non-passive window wheel listener so the
 * gesture is consumed before the browser can treat it as Back/Forward.
 */
export function useSpaceSwipe(options: SpaceSwipeOptions): SpaceSwipeSnapshot {
  const [swipe, setSwipe] = useState<SpaceSwipeSnapshot>(IDLE_SWIPE);
  const machineRef = useRef<SpaceSwipeMachine | null>(null);
  // Latest values for the long-lived machine / listener without re-subscribing every render
  const ctxRef = useRef(options);
  ctxRef.current = options;
  const { enabled, locked, fallbackWidth } = options;

  useEffect(() => {
    const machine = new SpaceSwipeMachine({
      canGo: (dir) => {
        const { spaces, activeIndex } = ctxRef.current;
        const nextIdx = activeIndex + dir;
        return nextIdx >= 0 && nextIdx < spaces.length;
      },
      onCommit: (dir) => {
        const { spaces, activeIndex, switchToSpace } = ctxRef.current;
        const target = spaces[activeIndex + dir];
        if (target) switchToSpace(target.id);
      },
      onChange: (snap) => setSwipe(snap),
    });
    machineRef.current = machine;
    return () => {
      machine.dispose();
      machineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      const ctx = ctxRef.current;
      const machine = machineRef.current;
      if (!machine || !ctx.enabled || ctx.locked || ctx.spaces.length < 2) return;
      if (isInsideOverflowingHScroll(event.target)) return;

      const panelWidth = ctx.shellRef.current?.clientWidth || fallbackWidth;
      machine.setWidth(panelWidth);
      const consumed = machine.handleWheel(event.deltaX, event.deltaY, event.ctrlKey);
      if (consumed) {
        event.preventDefault();
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [fallbackWidth]);

  useEffect(() => {
    machineRef.current?.setEnabled(enabled && !locked);
  }, [enabled, locked]);

  return swipe;
}
