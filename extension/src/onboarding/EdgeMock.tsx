import { useEffect, useRef, useState } from 'react';

type Phase = 'idle' | 'hover' | 'open' | 'away';

const PHASES: Phase[] = ['idle', 'hover', 'open', 'away'];
const DURATIONS: Record<Phase, number> = { idle: 1800, hover: 1100, open: 2800, away: 1500 };
const CURSOR_POS: Record<Phase, { left: string; top: string }> = {
  idle: { left: '62%', top: '58%' },
  hover: { left: '1.5%', top: '48%' },
  open: { left: '12%', top: '42%' },
  away: { left: '66%', top: '64%' },
};

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Decorative browser-window loop: the cursor goes to the left edge, the sidebar slides in, the
 * cursor leaves, it hides. Not interactive on purpose — the real edge of the page is the thing to try.
 */
export function EdgeMock() {
  const [phase, setPhase] = useState<Phase>('idle');
  const reduced = useRef(prefersReducedMotion());

  useEffect(() => {
    if (reduced.current) return;
    const timer = window.setTimeout(() => {
      setPhase((current) => PHASES[(PHASES.indexOf(current) + 1) % PHASES.length] ?? 'idle');
    }, DURATIONS[phase]);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const open = phase === 'open';
  const cursor = CURSOR_POS[phase];

  return (
    <div
      className="onb-window"
      data-testid="onboarding-edge-mock"
      data-open={open}
      aria-hidden="true"
    >
      <div className="onb-window-bar">
        <i />
        <i />
        <i />
        <span className="onb-window-url" />
      </div>
      <div className="onb-window-page">
        <div className="onb-sk onb-sk-hero" />
        <div className="onb-sk" style={{ height: 11, width: '72%' }} />
        <div className="onb-sk" style={{ height: 11, width: '55%' }} />
        <div className="onb-sk" style={{ height: 11, width: '64%' }} />
      </div>
      <div className="onb-edge-glow" data-on={phase === 'hover'} />
      <div className="onb-mock-sidebar" data-open={open}>
        <div className="flex items-center gap-1.5">
          <span className="onb-mock-pill" style={{ width: 15, background: 'var(--onb-accent)' }} />
          <span className="onb-mock-pill" style={{ width: '46%' }} />
        </div>
        <div className="flex gap-1.5">
          <span className="onb-mock-fav" />
          <span className="onb-mock-fav" />
          <span className="onb-mock-fav" />
          <span className="onb-mock-fav" />
        </div>
        <span className="onb-mock-pill" style={{ width: '88%' }} />
        <span className="onb-mock-pill" style={{ width: '74%' }} />
        <span className="onb-mock-pill" style={{ width: '81%' }} />
        <span className="onb-mock-pill" style={{ width: '58%', marginTop: 6 }} />
        <span className="onb-mock-pill" style={{ width: '69%' }} />
      </div>
      <svg
        className="onb-cursor"
        style={{ left: cursor.left, top: cursor.top }}
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          d="M4 2.5 20 11.2l-7.1 1.9L9.6 20.4 4 2.5Z"
          fill="#fff"
          stroke="#111"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
