# Arcline — Testing & Verification Guide

Arcline uses a 4-layer automated verification pipeline so every change is tested against both pure unit assertions and a real Chromium / Brave browser instance.

## 1. Quick Commands (`just`)

```bash
just check            # 1. Biome format check + Biome lint + TypeScript typecheck + Vitest unit/engine tests
just build            # 2. Production MV3 build (sidepanel + empty-space + background SW + IIFE overlay.js)
just check-extension  # 3. Real-browser chrome.developerPrivate 0-error diagnostics + 2x live reload
just e2e              # 4. Real-browser Playwright E2E suite (10 tests, 3 spec files)
just package          # 5. Chrome Web Store ZIP packaging & manifest/bundle validation
```

## 2. Unit & Engine Integration Tests (Vitest)

Vitest currently has 22 files and 197 tests under `extension/src/**/*.test.ts(x)` (`just check` on 2026-11-29). The core cases below are the original set. Later files cover the command bar, i18n, shortcuts, tab switcher, overlay continuity, new-tab routing, the runtime router, the native bridge, start-page modes, and shared appearance.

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

## 4. Real-Browser Playwright E2E Suite (`just e2e`)

Located under `extension/tests/e2e/` (10 `test(` cases):

- `edge-hover.spec.ts` (3 tests): startup paint, lazy iframe, graze and drag suppression, OOPIF hover, resize persistence, and auto-hide. Overlay interactions cover the context menu, Settings modal, and horizontal Space swipe. A third test covers hostile CSS, zoom invariance, SPA self-repair, scroll continuity, and background unload.
- `sidebar-workflows.spec.ts` (3 tests): Arc JSON import, Favorites, folders, Cmd+K, Theme Studio, inline rename, and onboarding. Command Bar popup versus new-tab mode, site search, and Escape. Start-page New Tab routing, and Escape on the empty canvas hiding only the bar.
- `resilience.spec.ts` (4 tests): Service Worker termination and expired OOPIF frame token. Ctrl+Tab MRU order across a Service Worker restart. Persistent profile restart with zero duplicate bookmarks. Native Side Panel on a restricted page closing when the user returns to a normal page.
