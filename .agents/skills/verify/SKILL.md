---
name: verify
description: Check that an Arcline change works the way a user would see it. Picks the right layer (unit, Playwright E2E, extension load, real OS key events), runs it with scripts/verify.sh, and lists what is still checked by hand. Use before reporting any Arcline change as done, and when adding a feature (add its check here).
---

# Verify Arcline

Run checks through `scripts/verify.sh`. CI (`.github/workflows/ci.yml`) runs the quick, browser and e2e steps as separate pnpm commands; the keys layer cannot run in CI (it needs a logged-in macOS desktop). Report the command, the pass/fail lines, and what was not covered.

| Layer | Command | Catches | Cannot see |
| --- | --- | --- | --- |
| quick | `scripts/verify.sh` | format, lint, types, Vitest (pure logic, engine with a Chrome mock), CLI tests | anything that needs a browser |
| e2e | `scripts/verify.sh e2e [spec]` | Playwright in Chromium: sidebar, overlay, Command Bar, import, MRU, restarts | browser shortcuts, `brave://` pages, real focus |
| browser | `scripts/verify.sh browser` | the built extension loads in Brave with zero errors and survives two reloads | behaviour |
| keys | `scripts/verify.sh keys [--only a,b] [--repeat n] [--tabs layout] [--no-build] [--keep]` | real OS key events in a throwaway Brave: extension commands, ⌃Tab, `brave://` pages, the address bar, focus | needs macOS, Brave, and Accessibility permission for the terminal |

Order: `quick` after every edit; the layer that covers the changed feature before reporting; `all` before a release.

## What covers each feature

Update this table when a feature or a check changes. "Manual" rows are gaps: close them with a check when the feature is next touched.

| Feature | Check |
| --- | --- |
| Spaces, pins, favorites derived from bookmarks | quick: `derive`, `engine` |
| Arc import | quick: `arc-import`; e2e: `sidebar-workflows` |
| Sidebar over the page (edge hover, resize, zoom, hostile CSS, bfcache) | quick: `edge-hover`; e2e: `edge-hover` |
| Folder peek, favorite reorder, pin hover actions | e2e: `folder-peek*`, `favorites-reorder`, `pin-hover-action` |
| Space swipe | quick: `space-swipe`; e2e: `edge-hover`, `folder-peek-overlay` |
| Command Bar, ⌘T, start page modes | quick: `command-bar`, `new-tab-routing`, `mode`; e2e: `sidebar-workflows` |
| Service Worker restart, native Side Panel fallback | e2e: `resilience` |
| Toggle Sidebar shortcut (docks the side panel) | keys: `sidebar-toggle` |
| Pin/Unpin shortcut | keys: `pin-toggle` |
| Tab Switcher state (steps, tap, digits, early input) | quick: `tab-switcher` |
| Tab Switcher on web pages (in-page frame, no window, focus kept) | keys: `page-*`; e2e: `edge-hover` (experimental Ctrl+Tab path, page cannot read the list), `resilience` (MRU after restart, Esc) |
| Tab Switcher on `brave://` pages and the address bar (window) | keys: `internal-*`, `omnibox-hold` |
| Native bridge / CLI | quick: `native-bridge`; `packages/arcline-cli` tests |
| Next/Previous Space shortcuts | manual: needs a second Space in the test profile |
| Tab Switcher: digits while ⌃ is held | quick only; macOS takes ⌃1–9 when "Switch to Desktop n" is on |
| Tab Switcher: click a card, click outside, another app takes focus (dismiss, focus returns to the page) | manual |
| Tab Switcher: the page cannot read the list or the session id | e2e: `edge-hover` (closed shadow root, DOM, performance entries) |
| Tab Switcher: Service Worker dies while the list is open (page stops forwarding keys after 2.5 s) | manual |
| Incognito (Tab Switcher cycles tabs instead of listing them) | manual: needs "Allow in Incognito" |
| Chrome (not Brave), Windows | manual: Chrome stable ignores `--load-extension` |

## Real-key runner (`scripts/real-keys/`)

`run.mjs` starts Brave with a fresh profile and the built extension, laid out like the browser Arcline is used in (vertical tabs on the right; `--tabs horizontal|vertical-left` for the others). It serves pages A–D locally and assigns ⌃Tab/⌃⇧Tab to the Tab Switcher through the shortcuts page's API. Then for each scenario it sets the recent-tab order, parks the pointer in the middle of the window, types keys with `keys.swift`, and reads the result through CDP. `--list` prints the scenarios; screenshots go to `scripts/real-keys/out/`.

A failure says why: the active tab, how many hotkey commands reached Arcline, and the switcher's last session (`arclineTabSwitcherLast` in the Service Worker: surface, ms until the view connected, outcome, and why it ended: `outcome`, `dismiss`, `view-closed`, `connect-timeout`, `replaced`, ...). Scenarios with a screenshot also check its pixels: the in-page list must be dark over the white test page while ⌃ is held, so a list that switches tabs but never appears fails.

To add a scenario, append to `scenarios` in `run.mjs`: `mru`, `keys` (steps of `keys.swift`), and what must hold afterwards (`expect` active tab, `surface`, or a `check(ctx)` returning problems). Add keys to `keys.swift` when needed. Run it with `--repeat 5`; a check that passes once is not yet a check.

Things that make results lie:

- Playwright switches on focus emulation while connected, so every page claims keyboard focus. The runner disconnects while keys are typed; keep it that way.
- Brave keeps running an old Service Worker when the version number did not change. The runner uses a fresh profile each run; when checking by hand, restart with a new profile, not `chrome.runtime.reload()` (which disables a `--load-extension` extension in Brave).
- A screenshot must be taken while ⌃ is still down. Adding steps before the keys (the pointer park) once pushed the capture past the release, and the pixel check then failed on a list that had already closed; scenarios with `screenshotAt` hold ⌃ for 1.4 s after the last Tab.
- Do not use the Mac while it runs (the runner stops with "someone is using the Mac" when the pointer leaves where it was parked): the keys and the pointer are real. A pointer left at the left edge opens Arcline's sidebar, which takes focus and dismisses the switcher; the runner parks it, but a hand on the mouse undoes that.
- Keys go to the frontmost app. `keys.swift` stops (exit 3) when another app comes forward, and releases held modifiers. "No command reached Arcline" means macOS or another app owns that shortcut on this machine (seen: ⌃Q, ⌃G); bind the command to another key for the test instead of weakening the check.
- On `brave://` pages and in the address bar the switcher opens a window. It has focus ~25 ms after the hotkey, but its view script loads later; `public/tab-switcher-early.js` catches a release in between. Before it existed, a 40 ms tap always left the window open and a 120–200 ms tap did so about one time in ten, which a single passing run would not show: repeat window scenarios (`--only internal-tap --repeat 5`) after touching the view's loading. A release in the first ~25 ms is still unseen; the window then waits for Esc, Enter, a click or a mouse move.

## Before reporting

State which layers ran and their results (for keys: the `--repeat` count and tab layout), which features the change touches that this table marks manual, and anything checked only by eye (screenshots in `out/`). If a check was skipped, say so.

## Open questions

- A page that stops keyup in its own capture listener hides the modifier's release from Arcline: the list then switches on the next mouse move, Esc or Enter instead. Not covered; no test page does this yet.

