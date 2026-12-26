# Chrome Web Store Listing — Arcline

> Last Updated: 2026-12-27  
> Chrome Web Store: **1.0.5 is live** (confirmed 2026-12-25). **1.0.6 submitted** on 2026-12-27, to publish on approval (status: pending review).  
> Submitting: `scripts/release.sh prepare`, then `scripts/release.sh fill` / `scripts/release.sh submit` (see [docs/RELEASE.md](docs/RELEASE.md)). Do not list keywords or shortcut names in the descriptions.
> Source and GitHub Release: **1.0.6** (2026-12-27).

Arcline ships with `_locales/en` and `_locales/ja` inside the extension bundle (`"default_locale": "en"`). Below is the complete store listing copy in **both English and Japanese**, along with permission justifications, data disclosures, and `1280×800` asset inventory.

---

## English Store Listing (`en`)

**Extension Name** [REQUIRED]
`__MSG_extName__` → **Arcline**

**Short Description** [REQUIRED] (`<= 132` chars; `96` chars in `_locales/en/messages.json`)
A vertical sidebar, command bar and tab switcher for the browser you already use.

**Detailed Description** [REQUIRED]
Plain text, uploaded as it is: [docs/store/description.en.txt](docs/store/description.en.txt)

---

## 日本語ストア掲載文 (`ja` / ローカライズ用)

**拡張機能名**
**Arcline**

**概要（短い説明）** (`48` 文字 / 上限 `132` 文字以内)
いつものブラウザに、縦のサイドバー、コマンドバー、タブスイッチャーを。

（短い説明はパッケージから入ります。直すときは `extension/public/_locales/ja/messages.json` の `extDescription` を変えて `scripts/release.sh package`。）

**詳細な説明**
ファイルの中身がそのまま掲載されます（プレーンテキスト）: [docs/store/description.ja.txt](docs/store/description.ja.txt)

---

**Category** [REQUIRED]: Productivity  
**Single Purpose** [REQUIRED]: Organizes browser tabs, bookmarks, and browsing history into an auto-hiding vertical sidebar with Spaces, a Command Bar on the new tab page, and a keyboard Tab Switcher.  
**Primary Language** [REQUIRED]: English (localized in Japanese via `_locales/ja`)

---

## Graphics & Assets (`1280×800` Ready)

| Asset | Dimensions | Status | EN / Universal Path | JA Path |
| --- | --- | --- | --- | --- |
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `extension/public/icons/icon-128.png` | `extension/public/icons/icon-128.png` |
| Small Promo Tile | 440×280 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-promo-small.png` | `release/cws-screenshots/ja/arcline-promo-small.png` (not uploaded: the store has one tile for all languages) |
| Screenshot 1 — Floating & docked sidebar + folder peek | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-overlay.png` | `release/cws-screenshots/ja/arcline-overlay.png` |
| Screenshot 2 — Tab Switcher (⌃Q held) with page pictures and Space rows | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-tab-switcher.png` | `release/cws-screenshots/ja/arcline-tab-switcher.png` |
| Screenshot 3 — Arc-style unified Command Bar (⌘T) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-command-bar.png` | `release/cws-screenshots/ja/arcline-command-bar.png` |
| Screenshot 4 — Space Theme Studio (Reading theme) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-theme-studio.png` | `release/cws-screenshots/ja/arcline-theme-studio.png` |
| Screenshot 5 — 1-click Arc import (`StorableSidebar.json`) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-arc-import.png` | `release/cws-screenshots/ja/arcline-arc-import.png` |

*(High-DPI originals are not in git. Reference copies are on the Mac Studio at `~/Code/Reference/Arcline/screenshots/` (`en` at the top level, Japanese under `ja/`). Store-size 1280×800 copies from the capture script are under `release/cws-screenshots/`. The CWS listing uses Small Promo Tile + five screenshots: overlay, Tab Switcher, command bar, theme studio, and Arc import. From 1.0.5 the Tab Switcher took the tools poster's slot. All five were captured again on 2026-12-22 and the promo tile on 2026-12-23 (drawn at 2x, exported at store size); the images approved with 1.0.4 are kept in `release/cws-upload-1.0.4/`.)*

---

## Permissions Justification

| Permission | Type | Justification |
| --- | --- | --- |
| `sidePanel` | permissions | Required to display the Arcline vertical sidebar inside Chrome's native Side Panel on restricted pages (`chrome://`, `brave://`) and when toggled via toolbar click or keyboard shortcut. |
| `tabs` | permissions | Required to list open tabs in the sidebar and Command Bar, focus/switch active tabs across windows, display audio playback status, mute/unmute tabs, manage Space tabs, and list tabs in the Tab Switcher. |
| `tabGroups` | permissions | Required to bind each workspace Space to a native browser Tab Group so tabs remain isolated per Space and collapse when switching Spaces. |
| `bookmarks` | permissions | Required to persist Global Favorites, Spaces, pinned tabs, and nested folders inside `Other Bookmarks / Arcline` so user data survives browser restarts. |
| `history` | permissions | Required to query local browsing history inside Arcline's unified Command Bar New Tab page so users can find and reopen previously visited URLs alongside open tabs and Favorites, and to show when a pinned page was last visited in the folder preview. Never leaves the device. |
| `storage` | permissions | Required to save user preferences (language, theme, search engine, hover timing), Space themes, open folder states, archive history (`chrome.storage.local`), and ephemeral tab bindings and Tab Switcher page pictures (`chrome.storage.session`) locally. |
| `alarms` | permissions | Required to run periodic checks every 30 minutes to auto-archive idle temporary tabs without keeping a persistent background service worker alive. |
| `favicon` | permissions | Required to render cached website icons locally using the browser's built-in `_favicon` endpoint with zero third-party network calls. |
| `nativeMessaging` | permissions | Required only for the optional local CLI bridge (`com.arcline.bridge`) on this computer. It lets the Arcline CLI and Raycast extension on the same computer read and edit Spaces, pins, bookmarks and site-search settings, list open tabs (title and URL), and switch tabs or Spaces. It makes no network connection and does not run unless the user installs the native host. |
| `http://*/*`, `https://*/*` (`content_scripts` & `web_accessible_resources`) | host_permissions | Required to inject the lightweight left-edge hover detector (`overlay.js`) and mount the local sidebar overlay frame (`sidepanel.html`) on web pages. When the user docks the sidebar beside the page, `overlay.js` adjusts local CSS layout styles (`padding-left`, viewport units, media queries, fixed/flex sizing) so page content stays clear, and restores them when undocked. The script does not extract or transmit page text, forms, passwords, or cookies. |
| `<all_urls>` | host_permissions | Required by `chrome.tabs.captureVisibleTab`, which accepts no narrower host permission. Once a tab has been in front for a moment, Arcline captures it and keeps a 480×300 WebP (a few KB to ~20 KB) in `chrome.storage.session` so the Tab Switcher can show the page on its card. Kept in memory only, at most 150 tabs and ~6 MB, deleted when the tab closes or the browser quits, never written to disk or transmitted. Incognito tabs, browser pages, and minimized windows are never captured; local `file:` pages only when the user allows file access. Nothing is taken while Arcline's own sidebar, Command Bar, or switcher covers the page. Adds no new permission warning (same "Read and change all your data on all websites"). The user can turn the pictures off in Settings, which also deletes the ones held; people updating from 1.0.4 are told once in the sidebar. |

The dashboard has one field for all host permissions (「ホスト権限が必要な理由」, up to 1000 characters). It is filled by hand: `cws fill` does not touch the privacy tab. Text in the 1.0.5 draft since 2026-12-23:

> Shows the left-edge hover sidebar, the Command Bar popup, and the user's Favorite keyboard shortcuts on web pages. It also takes a small picture of each tab the user has viewed (chrome.tabs.captureVisibleTab, which requires <all_urls>) so the Tab Switcher can show the page on its card. Pictures are kept only in memory on the device, deleted when the tab closes or the browser quits, never transmitted, and can be turned off in Settings.

---

## Privacy & Data Use

- **Does the extension collect user data?** **No**
- **Data is NOT sold to third parties**: `[x]`
- **Data is NOT used for purposes unrelated to the extension's core functionality**: `[x]`
- **Data is NOT used for creditworthiness or lending purposes**: `[x]`
- **Remote Code**: No remote code used.
- **Privacy Policy URL**: `https://github.com/yama662607/Arcline/blob/main/PRIVACY.md`
- **Homepage / Support URL**: `https://github.com/yama662607/Arcline` / `https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform` (the feedback form, as set in the dashboard)

## Version History

| Version | Date | Changes | Status |
| --- | --- | --- | --- |
| 1.0.6 | 2026-12-27 | In-page docked sidebar (`⌃G` or dock button): keeps the sidebar docked beside web pages with square right edge, drag-to-resize handle, `document_start` first-paint backing, and local layout fitting (including `vw`, width media queries, fixed/overlay layers, centered players, and overflowing flex rows such as YouTube watch columns). Native Side Panel remains the fallback on restricted pages (`chrome://`, `brave://`), left-aligned at the saved width with a plain light/dark gutter, drag resize, and a `?` explanation button. Security and stability fixes: authenticated port isolation for host/theme messages, serialized frame token persistence, private/regular tab separation in bridge and Command Bar, preview capture generation/pinch/opt-out guards, Command Bar cold-open input protection, modal stacking & initial frame-click routing, scroll-restore/zoom/focus-return fixes, window-scoped native panels, and flicker fixes. | Submitted 2026-12-27, to publish on approval (status: pending review). GitHub tag and Release `1.0.6`. |
| 1.0.5 | 2026-12-22 | Tab Switcher (⌃Q held): the tabs used last, most recent first, then one row per Space (nine to a row), with pictures of pages viewed; ⌃Q, Q and Tab go on into the next Space at a row's end, F/B and arrows go around the row, N/P straight up and down; ⌫ or Delete closes the selected tab; Start Guide step to try it. Start Guide gains a Spaces step (make one with +, then go back), mentions ⌃G for keeping the sidebar open, and its Japanese reads more plainly. The Start Guide resumes where it was left and no longer closes the window when it is the last tab. Command Bar: the Enter that confirms a Japanese conversion no longer searches, the list no longer flickers while typing, and every open tab says "Switch to Tab". Site search now starts with Tab only: a space after a site's short name no longer switches to it. Pictures are kept in memory only (`chrome.storage.session`), which needs the new `<all_urls>` host permission for `captureVisibleTab` (no new permission warning). The in-page Ctrl+Tab experiment was removed. Page pictures can be turned off in Settings, and a one-time note after the update says they are taken. Switching Spaces has no default key now (⌃⇧←/→ is left to assign); ⌃⇧D stays on Pin/Unpin. Incognito windows no longer reach disk: auto-archive leaves them alone, and what is pinned or grouped there makes no bookmark. | Submitted 2026-12-23, to publish on approval. Passed review; 1.0.5 confirmed live on 2026-12-25. GitHub tag and Release `1.0.5`. |
| 1.0.4 | 2026-12-07 | Folder preview fixes: no flicker when it opens or closes, closes soon after the pointer leaves (and the overlay with it), two-finger Space swipe works while it is open, lines up with its row, does not open for an expanded folder or steal focus from a field. First-run setup creates one Arcline root and one Space. | On GitHub Releases. Submitted to the Chrome Web Store on 2026-12-08, rejected for a keyword list, resubmitted without it the same day; approved and published 2026-12-08. |
| 1.0.3 | 2026-12-03 | GitHub Release of current main. The overlay survives back-forward cache. Favorites reorder by holding an icon. Folder hover opens a preview to the right. An open pin shows minus, a closed pin shows ×. Chrome surfaces share the search-field rim. Raycast can search live tabs, switch Spaces, and pin the active tab. | On GitHub Releases. Not uploaded; superseded by 1.0.4. |
| 1.0.2 | 2026-11-29 | Store package. Includes the 1.0.1 work (Command Bar modes, Ctrl+Tab MRU across Service Worker restarts, Ctrl+G, rebuilt Start Guide, in-extension Guide, Native Messaging CLI bridge), a native Side Panel close that slides with Brave, and a context menu that stays on screen so “Move to another Space” remains visible. | Review approved. |
| 1.0.1 | 2026-11-29 | Prepared, then superseded by 1.0.2 before upload. | Not uploaded. |
| 1.0.0 | 2026-11-24 | Public release: bilingual EN/JA UI (`_locales` + live switcher), 4-step Start Guide onboarding, Arc-style Unified Command Bar New Tab page (fusing open tabs, Favorites, Space pins, browser History, actions, and Site Search shortcuts), global command support + Raycast Extension, AI-ready `arcline` CLI & Skill, zoom-invariant left-edge hover overlay, native Side Panel styling sync, and Space Theme Studio. | Tagged and published on GitHub Releases. |
