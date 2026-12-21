// Runs before the Tab Switcher view's module script: the switcher window has focus ~25 ms after
// the hotkey, well before the view has loaded, and a quick tap releases the modifier in between.
// Remember that release so the view can act on it (src/tab-switcher/main.ts).
window.__arclineSwitcherEarly = { released: false };
window.addEventListener(
  'keyup',
  (e) => {
    const isModifier = e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta';
    if (isModifier && !e.ctrlKey && !e.altKey && !e.metaKey) {
      window.__arclineSwitcherEarly.released = true;
    }
  },
  true,
);
