---
name: verify
description: Check that an Arcline change works the way a user would see it. Picks the right layer (unit, Playwright E2E, extension load, real OS key events), runs it with scripts/verify.sh, and lists what is still checked by hand. Use before reporting any Arcline change as done, and when adding a feature (add its check here).
---

# Verify Arcline

Run checks through `scripts/verify.sh`. CI (`.github/workflows/ci.yml`) runs the same `scripts/verify.sh quick` and `ARCLINE_BROWSER=chromium scripts/verify.sh ui` commands; the keys layer cannot run in CI (it needs a logged-in macOS desktop). Report the command, the pass/fail lines, and what was not covered.

| Layer | Command | Catches | Cannot see |
| --- | --- | --- | --- |
| quick | `scripts/verify.sh` | format and lint (including CLI and scripts), types (extension, E2E, Raycast with Bun), Vitest (pure logic, engine with a Chrome mock), CLI tests | anything that needs a browser |
| ui | `scripts/verify.sh ui [spec...]` | one MV3 build, browser diagnostics with two reloads, then E2E | OS shortcuts and real focus |
| e2e | `scripts/verify.sh e2e [spec]` | Playwright in Chromium: sidebar, overlay, Command Bar, import, MRU, restarts. The Tab Switcher opens through `arcline.pressSwitcherHotkey()` (the hotkey's handler, exposed in the Service Worker) while the test holds Control in the page | browser shortcuts, `brave://` pages, real focus |
| browser | `scripts/verify.sh browser` | the built extension loads in Brave with zero errors and survives two reloads | behaviour |
| keys | `scripts/verify.sh keys [--only a,b] [--repeat n] [--tabs layout] [--hotkey q\|tab] [--input-source id] [--no-build] [--keep]` | real OS key events in a throwaway Brave: extension commands, the Tab Switcher hotkey (default ⌃Q), its move keys, Space rows, `brave://` pages, the address bar, focus | needs macOS, Brave, and Accessibility permission for the terminal |

Run `quick` after edits and `ui [spec...]` for UI or browser integration changes. Use `scripts/dev.sh fix` for formatting and lint, review the diff, then rerun `quick`. Run `all` before a release on a Mac with the desktop reserved. The default and CI never send OS keys.

## Keep the checks useful

- Reproduce each gap before changing the code. Add a test at the least expensive layer that can observe the failure and update the table below. Keep browser checks for integration boundaries.
- Use `scripts/verify.sh unit <filter>` to iterate. Shell changes need `--help`, bad arguments, forwarded filters and failure exits checked from a second working directory. Keep the CI job and local commands aligned.
- Record the browser, worker count, timing and any failed first attempt. For scroll failures run `scripts/verify.sh e2e edge-hover -g "scroll continuity" --workers=4 --repeat-each=5 --retries=0`. The original 26 pins allowed only 147px of scrolling when the child viewport changed after zoom. A headed Retina run also reached a 2244px iframe height. Keep enough pins to exercise 240px, wait for that exact session value and verify restoration within 20px after both navigation and a tab switch. Retain the failure and the iframe dimensions. The test checks the host width. Compare headless viewport changes with `ARCLINE_HEADED=1 scripts/verify.sh e2e edge-hover -g "scroll continuity" --workers=1 --retries=0` before attributing them to the extension.

## Low-cost extension E2E workflow

- In an isolated checkout, install with `scripts/dev.sh setup --offline` if the
  locked packages are already cached. Build once with `scripts/build.sh`; after test-only edits
  reuse that checkout's unchanged `extension/dist`. Never reuse a mutable personal profile.
- Fast headless Chromium regression (same bundled browser that CI uses):
  `ARCLINE_BROWSER=chromium scripts/verify.sh e2e onboarding-flow page-keys tab-switcher --workers=1 --retries=0`.
  For a test-only iteration after the build, use the same arguments with
  `scripts/verify.sh e2e --no-build`. For fixture changes also run
  `fixture-lifecycle resilience`; run the wider suite once before integration. Capture JSON
  with `PLAYWRIGHT_JSON_OUTPUT_FILE=/unique/run/report.json` and `--reporter=list,json`.
  Choose a distinct checkout or output directory for concurrent runs. Do not run OS-key
  tests as part of routine automated headless verification.
- One test owns a fresh persistent Chromium context, random loopback port and temporary
  profile. `withTestResources` covers initialization as well as body/teardown; on a failed
  browser close it retains the profile and still attempts server shutdown. Both original
  and cleanup errors are reported. Do not blindly delete leftover profiles or kill other
  browsers. `fixture-lifecycle` causes real setup and close failures and checks disposal.
- Keep waits that intentionally exercise hover delays, dwell, inactivity, security
  (synthetic key must not act), preview suppression, or timing/jitter. Replace positive
  readiness waits with assertions on the actual state. A failed fast trial is evidence:
  native side-panel fallback needs the prior settling interval until a better click
  readiness signal is validated. Do not shorten negative observation windows simply
  because an initial snapshot is already negative.

## What covers each feature

Update this table when a feature or a check changes. "Manual" rows are gaps: close them with a check when the feature is next touched.

| Feature | Check |
| --- | --- |
| Script arguments | quick: `scripts/tests/entrypoints.sh` runs clean against a temporary directory and checks that invalid key options fail before browser startup |
| Spaces, pins, favorites derived from bookmarks | quick: `derive`, `engine` |
| Move to another Space | quick: `sidebar-menus`, e2e: `sidebar-menus` (pin, folder and live tab destinations), `edge-hover` (tab submenu) |
| Sidebar dialogs (Settings, Theme, Space) | e2e: `sidebar-dialogs` (simulated missing `closedBy`), `edge-hover` (native dismiss), `sidebar-workflows` |
| Settings tabs share swipe and empty-page toggles, keep archive queries and import errors | e2e: `sidebar-dialogs` |
| Pin and tab drop zones, folder targets | quick: `drag`, e2e: `pinned-drag` (saved parent), `favorites-reorder` |
| Switcher window exclusion and tab/window ID reuse | quick: `background/index.test.ts` (including tab → window retry and closed state on failure) (fake Chrome events), e2e: `tab-switcher`, `resilience` |
| Engine command behavior | quick: `background/engine.test.ts` exercises each command via the serialized public entry point, checking bookmarks, tabs, groups, metadata and archives. `space-update` covers shared names and legacy themes |
| Guide and Start Guide share language changes in both directions | e2e: `onboarding-flow` |
| Core is usable without Chrome globals | quick: `scripts/verify.sh types` also checks production logic against `tsconfig.core.json` without extension types |
| Languages, saved preferences, dictionary keys and placeholders, manifest translations | quick: `i18n` compares both sets of resources with `core/languages.ts` |
| Record, cancel and clear custom and favorite shortcuts, keep the alias | e2e: `sidebar-dialogs` and `page-keys`. Use `keys` for browser commands. |
| Arc import | quick: `arc-import`; e2e: `sidebar-workflows` |
| Sidebar over the page (edge hover, resize, zoom, hostile CSS, bfcache) | quick: `edge-hover`; e2e: `edge-hover` |
| Folder peek, favorite reorder, pin hover actions | e2e: `folder-peek*`, `favorites-reorder`, `pin-hover-action` |
| Space swipe | quick: `space-swipe`; e2e: `edge-hover`, `folder-peek-overlay` |
| Command Bar, ⌘T, start page modes | quick: `command-bar`, `new-tab-routing`, `mode`; e2e: `sidebar-workflows` |
| Site search starts with Tab only (a prefix and a space stay ordinary text), in the Command Bar and the Start Guide demo | quick: `command-bar`, `CommandBar`; e2e: `sidebar-workflows`; Raycast keeps prefix + space: manual |
| Service Worker restart, native Side Panel fallback (left-aligned width, resize, `?` explanation) | e2e: `resilience`, `page-dock` |
| Sidebar docked in the page: every way a box escapes its room (fixed, absolute, `vw`, media queries, closed shadow roots, unreadable stylesheets), undocking gives the page back unchanged, first paint never without the sidebar, script and stylesheet disagreeing on the width, zoom, width, later menus/drawers/dialogs and menus in a layer over the window, the page changing corrected boxes, Back, an extension update, SVG files, full screen, small windows, its own button, and that the page can read neither the frame token nor the Space colours | quick: `page-fit`, `tab-previews`; e2e: `page-dock` (compares with a real window that much narrower) |
| Sidebar docked on real sites | manual: sites change; compare a page docked with the same page in a narrower window |
| Toggle Sidebar shortcut (docks the sidebar beside the page) | keys: `sidebar-toggle`; on `brave://` pages, where the Side Panel stands in: manual |
| Pin/Unpin shortcut | keys: `pin-toggle` |
| Tab Switcher state (steps, rows, wrap, tap, digits, early input, clicks) | quick: `tab-switcher` |
| Tab Switcher rows per Space, bound move keys, Space switch on release, unbound keys kept from the page | e2e: `tab-switcher`; keys: `letters-back`, `space-rows`, `space-arrows` |
| Tab Switcher key settings (sanitizing, defaults per platform) | quick: `tab-switcher`, `settings`; the editor in Settings › Shortcuts: manual |
| Fresh install: switcher on ⌃Q, Pin/Unpin on ⌃⇧D, Space switching without a key | e2e: `tab-switcher`; keys: setup fails otherwise (⌃Q), `pin-toggle` (⌃⇧D) |
| Tab Switcher next/back (hotkey, Q/A, Tab: past a row's end into the next Space) vs right/left (F/B, arrows: around the row), and ⌫/Delete closing the selected tab (the tab the list is drawn in closes the switcher too) | quick: `tab-switcher` (advance, closed); e2e: `tab-switcher` (across Spaces, ⌫ and Delete, drawn-in tab); keys: `space-rows`, `close-tab` |
| Tab Switcher previews (captured once a tab settles and at the hotkey, kept in storage.session, dropped on close, stale page hidden, none while the sidebar covers the page) and the grid layout (one card size fitted across and down, names above rows) | quick: `tab-previews`, `tab-switcher` (grid/window size); e2e: `tab-switcher`; keys: screenshots of `space-rows`, `internal-hold` (look at them) |
| Start Guide: Tab Switcher step (bound key in the title, practice checked off by a real open/leave/return, practice tab, unbound key) | e2e: `tab-switcher` (Start Guide); the no-reaction hint after 12 s and real ⌃Q on the guide page: manual |
| Start Guide: Spaces step (one Space: make one then back to it; several: switch away and back; the guide tab stays in front; the switcher step names the Space rows only with more than one Space) | e2e: `onboarding-spaces`, plus the step order in `sidebar-workflows`; the real + dialog and dots on the overlay: manual or a headless walk |
| Start Guide as a whole: reload and finish, the sidebar (and its dialog) never covering the text, the last step's title on a short window | e2e: `onboarding-flow` |
| Command Bar while typing: one list change per key, no flicker; a space typed before the history answer | e2e: `command-bar-typing`; quick: `CommandBar` |
| Keys a web page makes itself drive nothing (only real presses) | e2e: `page-keys` |
| Tab Switcher over a page's modal dialog and `::backdrop`, ⌃+click on a card, its window when the browser is off screen | e2e: `tab-switcher`; full-screen video: manual |
| Switcher key presets off macOS (no Ctrl+W/N/T) | quick: `SwitcherKeysEditor`; Ctrl+Tab on a real Windows/Linux: manual |
| Tab Switcher on web pages (in-page frame, no window, focus kept) | keys: `page-*`; e2e: `edge-hover` (page cannot read the list), `resilience` (MRU after restart, Esc) |
| Tab Switcher on `brave://` pages and the address bar (window) | keys: `internal-*`, `omnibox-hold` |
| Native bridge / CLI | quick: `native-bridge`, CLI `bridge-protocol.test.mjs` compares host, CLI and Raycast names plus the retry allowlist |
| Next/Previous Space shortcuts (no default key; the user assigns one) | manual: needs a second Space in the test profile |
| Page pictures off in Settings (not captured, held ones deleted), the one-time notice after an update | e2e: `tab-switcher`, `update` (a real reload from 1.0.4: the notice and the keys); quick: `tab-previews`, `settings`, `update-notice`. A Chrome Web Store update itself: manual |
| Incognito windows stay off disk (auto-archive, a pin's remembered page, browser Pin tab and group naming) | quick: `engine`, `derive`; in a real Incognito window: manual (allow Arcline in Incognito, pin and group there, check the bookmarks) |
| Tab Switcher: digits while ⌃ is held | quick only; macOS takes ⌃1–9 when "Switch to Desktop n" is on |
| Tab Switcher: click a card, click outside, another app takes focus (dismiss, focus returns to the page) | manual |
| Tab Switcher: the page cannot read the list or the session id | e2e: `edge-hover` (closed shadow root, DOM, performance entries) |
| Tab Switcher: Service Worker dies while the list is open (page stops forwarding keys after 2.5 s) | manual |
| Incognito (Tab Switcher cycles tabs instead of listing them) | manual: needs "Allow in Incognito" |
| Chrome (not Brave), Windows | manual: Chrome stable ignores `--load-extension` |

### Native bridge dispatch

Use the port mock in `native-bridge.test.ts` for request, response and error coverage. Use
`engine.test.ts` for mutations made by a command. Neither check connects to a real profile.

| Bridge methods | Effect |
| --- | --- |
| `ping`, `spaces.list`, `space.tree`, `bookmarks.tree`, `tabs.list` | Read browser or extension state |
| `space.create`, `space.rename`, `space.theme`, `space.delete`, `space.switch` | Engine `createSpace`, `updateSpace` (rename and theme), `deleteSpace`, `switchSpace`. Delete preview only reads. |
| `pin.rename`, `pin.move`, `favorite.add`, `favorite.delete` | Engine `renameBookmark`, `moveNode`, `addUrlFavorite`, `removeFavorite` |
| `pin.delete`, `folder.delete`, `bookmarks.delete` | Protect roots, check folder type and recursion, preview or delete. Engine `deleteBookmark` inside Arcline, browser API outside. Verify the node disappeared. |
| `folder.rename` | Check protected roots and type, then use the Engine rename operation directly to preserve write order and return the previous title. |
| `pin.add`, `tabs.pinActive`, `folder.create` | Create bookmarks without binding a tab or remembering an open folder |
| `bookmarks.move`, `tabs.focus` | Direct browser move (including external nodes) or tab and window focus |
| `siteSearch.list`, `siteSearch.add`, `siteSearch.edit`, `siteSearch.delete`, `siteSearch.setEnabled` | Read or update site search settings |

## Real-key runner (`scripts/real-keys/`)

`scripts/verify.sh keys --preflight` checks macOS event posting from the actual Swift helper before a desktop run. It does not launch Brave, change permissions, move the pointer or send keys. If it exits 2 for Accessibility, check the launching app (including the server for a remote session). Report these scenarios as unverified. The regular runner checks again before building or changing the input source. A successful preflight alone does not verify shortcuts or screen capture. On macOS, `quick` checks the success and denial paths in an isolated copy with a stub helper.

`run.mjs` starts Brave with a fresh profile and the built extension, laid out like the browser Arcline is used in (vertical tabs on the right; `--tabs horizontal|vertical-left` for the others). It serves pages A–G locally, checks that the fresh install put the Tab Switcher on ⌃Q (or with `--hotkey tab` assigns ⌃Tab/⌃⇧Tab through the shortcuts page's API), and creates Spaces Work (pages E, F) and Play (G), the last two rows of the switcher. `--input-source <id>` types with that input source selected and restores the previous one afterwards. Then for each scenario it sets the recent-tab order, parks the pointer in the middle of the window, types keys with `keys.swift`, and reads the result through CDP. `--list` prints the scenarios; screenshots go to `scripts/real-keys/out/`.

A failure says why: the active tab, how many hotkey commands reached Arcline, and the switcher's last session (`arclineTabSwitcherLast` in the Service Worker: surface, ms until the view connected, outcome, and why it ended: `outcome`, `dismiss`, `view-closed`, `connect-timeout`, `replaced`, ...). Scenarios with a screenshot also check its pixels: the in-page list must be dark over the white test page while ⌃ is held, so a list that switches tabs but never appears fails.

To add a scenario, append to `scenarios` in `run.mjs`: `mru`, `keys` (steps of `keys.swift`), and what must hold afterwards (`expect` active tab, `surface`, or a `check(ctx)` returning problems). Add keys to `keys.swift` when needed. Run it with `--repeat 5`; a check that passes once is not yet a check.

Things that make results lie:

- After `page.setViewportSize`, headless Brave sends real mouse input near the bottom of the window to the page instead of the sidebar's frame (old builds too), and on a busy machine now and then elsewhere. A click that no frame received is not a bug in the sidebar: log pointer events in both documents before looking for one.
- Playwright switches on focus emulation while connected, so every page claims keyboard focus. The runner disconnects while keys are typed; keep it that way.
- Brave keeps running an old Service Worker when the version number did not change. The runner uses a fresh profile each run; when checking by hand, restart with a new profile, not `chrome.runtime.reload()` (which disables a `--load-extension` extension in Brave).
- A screenshot must be taken while ⌃ is still down. Adding steps before the keys (the pointer park) once pushed the capture past the release, and the pixel check then failed on a list that had already closed; scenarios with `screenshotAt` hold ⌃ for 1.4 s after the last Tab.
- Do not use the Mac while it runs (the runner stops with "someone is using the Mac" when the pointer leaves where it was parked): the keys and the pointer are real. A pointer left at the left edge opens Arcline's sidebar, which takes focus and dismisses the switcher; the runner parks it, but a hand on the mouse undoes that.
- Run the letter scenarios with the Mac's usual input source and with a plain layout (`--input-source com.apple.keylayout.US`; ABC is not enabled on every Mac): an input method could take ⌃+letter first. On this Mac ATOK did not (13/13 with both, 2026-12-21).
- The runner brings Brave to the front and types into it, taking the keyboard from whoever uses the Mac. Run it only when the user says so (or is away). A person using the Mac meanwhile makes scenarios fail at random across a run: a scattered set of failures means the run is void, not the code broken. Playwright E2E runs headless and needs no window in front.
- A run that crashed before cleanup can leave its Brave listening on the port; the next run would drive that one. The runner now refuses a busy port; `pgrep -fl arcline-real-keys` finds the leftover.
- Every scenario failing with "someone is using the Mac", or `keys.swift` naming the Accessibility permission, means the app that started the run may not post events: macOS drops them silently. Allow that app (the terminal, or the agent's own app) in System Settings › Privacy & Security › Accessibility. The run says nothing about Arcline.
- In a visible Brave on a 2x display, Playwright's `viewport` option forces a pixel ratio of 1 on the page, and the docked sidebar's frame is then laid out twice as wide and cut off. Use `viewport: null` to look at the sidebar itself in a visible window; headless is not affected.
- Keys go to the frontmost app. `keys.swift` stops (exit 3) when another app comes forward, and releases held modifiers. "No command reached Arcline" means macOS or another app owns that shortcut on this machine (seen on the maintainer's Mac: Raycast app hotkeys ⌃M ⌃R ⌃S ⌃W ⌃X ⌃Z, BetterTouchTool ⌃1–⌃4 ⌃6; ⌃Q and ⌃G were freed for Arcline); bind the command to another key for the test instead of weakening the check.
- On `brave://` pages and in the address bar the switcher opens a window. It has focus ~25 ms after the hotkey, but its view script loads later; `public/tab-switcher-early.js` catches a release in between. Before it existed, a 40 ms tap always left the window open and a 120–200 ms tap did so about one time in ten, which a single passing run would not show: repeat window scenarios (`--only internal-tap --repeat 5`) after touching the view's loading. A release in the first ~25 ms is still unseen; the window then waits for Esc, Enter, a click or a mouse move.

## Before reporting

State which layers ran and their results (for keys: the `--repeat` count and tab layout), which features the change touches that this table marks manual, and anything checked only by eye (screenshots in `out/`). If a check was skipped, say so.

## Open questions

- A page that stops keyup in its own capture listener hides the modifier's release from Arcline: the list then switches on the next mouse move, Esc or Enter instead. Not covered; no test page does this yet.

