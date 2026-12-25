# Arcline — Testing & Verification Guide

Arcline uses a 4-layer automated verification pipeline so every change is tested against both pure unit assertions and a real Chromium / Brave browser instance.

## 1. Quick Commands (`just`)

```bash
just check            # 1. Biome format check + Biome lint + TypeScript typecheck + Vitest unit/engine tests
just build            # 2. Production MV3 build (sidepanel + empty-space + background SW + IIFE overlay.js)
just check-extension  # 3. Real-browser chrome.developerPrivate 0-error diagnostics + 2x live reload
just e2e              # 5. Real-browser Playwright E2E suite
just package          # 5. Chrome Web Store ZIP packaging & manifest/bundle validation
```

## 2. Unit & Engine Integration Tests (Vitest)

Vitest runs every `extension/src/**/*.test.ts(x)` file (`just check` prints the counts). The core cases below are the original set. Later files cover the command bar, i18n, shortcuts, tab switcher, overlay continuity, new-tab routing, the runtime router, the native bridge, start-page modes, and shared appearance.

Located under `extension/src/core/tests/` and `extension/src/background/engine.test.ts`:

- `arc-import.test.ts`: Arc `StorableSidebar.json` parser, Space theme/icon extraction, duplicate/search/empty-folder cleanup.
- `archive.test.ts`: Inactive temporary tab selection and archive deduplication/merging.
- `colors.test.ts`: Neutral charcoal (`-1`) handling, OKLCH Space palette, and Tab Group color mapping.
- `derive.test.ts`: Pure `Snapshot -> SidebarState` derivation, per-Space `lastActiveTabId`, and `O(1)` live tab patching.
- `edge-hover.test.ts`: Deterministic `EdgeHoverMachine` dwell, graze rejection, drag suppression, lock state, and cross-monitor pointer leave cancellation.
- `settings.test.ts`: Default settings and numeric clamping.
- `space-swipe.test.ts`: Horizontal two-finger trackpad `SpaceSwipeMachine`, threshold commit, rubber-band resistance, same-direction inertia lock, and 0ms sign-reversal unlock for instant back-and-forth swiping.
- `space-theme.test.ts`: 2D color orbit coordinate conversion, harmony modes, multi-layer radial/linear gradient CSS generation, and neutral charcoal floor.
- `engine.test.ts`: End-to-end `Engine` command queue execution against an in-memory Chrome API mock.

## 3. Real-Browser Runtime Diagnostics (`just check-extension`)

`extension/scripts/check-extension.mjs` launches Brave (or Playwright Chromium when `ARCLINE_BROWSER=chromium`), inspects `chrome.developerPrivate.getExtensionsInfo()`, performs two live extension reloads, opens `sidepanel.html` and a live webpage with `overlay.js`, and asserts zero manifest, runtime, console, or page errors.

## 4. Real OS Key Events (`scripts/verify.sh keys`)

Playwright types into the page through CDP, so browser shortcuts (extension commands) never fire. `scripts/real-keys/run.mjs` starts Brave with a fresh profile, types real macOS key events with `scripts/real-keys/keys.swift`, and checks the Tab Switcher (web pages, `brave://` pages, the address bar, move keys and Space rows); look at the `space-rows` and `internal-hold` screenshots for the layout and previews, Toggle Sidebar and Pin/Unpin. `--input-source <id>` repeats a run with another input source; `--hotkey tab` with the switcher on ⌃Tab. `--list` prints the scenarios. Which feature each layer covers is in `.agents/skills/verify/SKILL.md`.

## 5. Real-Browser Playwright E2E Suite (`just e2e`)

Located under `extension/tests/e2e/` (`pnpm --dir extension exec playwright test --list` prints every case). Among them:

- `edge-hover.spec.ts`: the Tab Switcher frame on a web page (the page cannot read its list or session id; releasing Control switches). Startup paint, lazy iframe, graze and drag suppression, OOPIF hover, resize persistence, and auto-hide. Overlay interactions cover the context menu, Settings modal, and horizontal Space swipe. A third test covers hostile CSS, zoom invariance, SPA self-repair, scroll continuity, and background unload.
- `page-dock.spec.ts`: the sidebar docked in the page. A fixture holds one box per way a page escapes the room it is given; docked in a 1280px window, each must sit where it sits in a real 1000px window, and undocking must restore the markup. Also the first paint (never without the sidebar, and the page's scripts notice nothing), a page whose script and stylesheet disagree on the width, zoom, width changes, menus, drawers and modal dialogs opened later (also removed while open, and menus in a layer over the window), the page changing what was corrected, going back, an extension update, SVG files, full screen, small windows, and what a page can read about the user.
- `tab-switcher.spec.ts`: the switcher's keys (custom sets, Emacs letters, Space rows with up/down keeping the column), the Start Guide practice step, and previews: a page seen for a moment gets a picture on its card, kept only in `chrome.storage.session`, hidden once the tab moves to another page, dropped when the tab closes, and not taken while Arcline's sidebar covers the page. Screenshots go to `test-results/visual/` (`tab-switcher-rows.png`, `tab-switcher-previews.png`).
- `sidebar-workflows.spec.ts`: Arc JSON import, Favorites, folders, Cmd+K, Theme Studio, inline rename, and onboarding. Command Bar popup versus new-tab mode, site search, and Escape. Start-page New Tab routing, and Escape on the empty canvas hiding only the bar.
- `resilience.spec.ts`: Service Worker termination and expired OOPIF frame token. Tab Switcher MRU order across a Service Worker restart. Persistent profile restart with zero duplicate bookmarks. Native Side Panel on a restricted page closing when the user returns to a normal page.
