# Chrome Web Store Listing — Arcline

> Last Updated: 2026-12-22  
> Chrome Web Store: **1.0.4 submitted** on 2026-12-08 with this listing text, the five new screenshots per language, and the small promo tile. It was rejected that day for "excessive keywords" (the list of site-search shortcuts in the Command Bar paragraph), and **resubmitted** the same day without the list. **Approved and published** on 2026-12-08; the live listing is 1.0.4. 1.0.3 was skipped.  
> Submitting: `just cws-prepare`, then `just cws fill` / `just cws submit` (see [docs/RELEASE.md](docs/RELEASE.md)). Do not list keywords or shortcut names in the descriptions.  
> Source and GitHub Release: **1.0.4** (2026-12-07).

Arcline ships with `_locales/en` and `_locales/ja` inside the extension bundle (`"default_locale": "en"`). Below is the complete store listing copy in **both English and Japanese**, along with permission justifications, data disclosures, and `1280×800` asset inventory.

---

## English Store Listing (`en`)

**Extension Name** [REQUIRED]
`__MSG_extName__` → **Arcline**

**Short Description** [REQUIRED] (`<= 132` chars; `96` chars in `_locales/en/messages.json`)
Vertical sidebar for Chrome and Brave. Floats until you dock it. Search tabs, pins, and history.

**Detailed Description** [REQUIRED]
Arcline is a vertical sidebar for Chrome and Brave. It stays off the left edge until you hover, or sits in the browser side panel. Press `⌃G` to switch.

It is open source, and feature requests are very welcome (details at the end).

Key Features

1. Sidebar (`⌃G`)
Hover the left edge and it slides out at 0px of layout width. `⌃G`, or the dock button at the bottom left, pins it into the browser side panel. Page zoom does not resize it. On `chrome://` and `brave://` pages it uses the browser's own side panel.

2. Command Bar (`⌘T`)
`⌘T` on any page searches the web (Google, DuckDuckGo, or Brave), open tabs, Favorites, Space pins and folders, history, and archived tabs. Type a site's short name and press Tab to search inside that site.

3. Tab Switcher (⌃Q)
Hold ⌃Q to see the tabs you used last in this window, most recent first, and one row per Space below, up to nine tabs in a row. A tab you have viewed shows a picture of its page (you can turn pictures off in Settings). Press ⌃Q again to move on; past the end of a row it goes into the next Space. Let go to switch. ⌫ closes the selected tab. The move keys can be changed in Settings.

4. Space colors
Each Space can use one to three colors, a harmony (Manual, Analogous, Complementary, Triadic), its own intensity and film grain, and its own light or dark appearance. A two-finger horizontal swipe on the sidebar changes Spaces and does not trigger Back or Forward.

5. Folders, favorites, pins
Hover a folder to see and search its contents beside the sidebar. Arrow keys and Enter open a result. Drag Favorites to reorder them. `−` unloads an open pin. `×` removes a closed pin.

6. Arc import
Import `StorableSidebar.json`: Spaces (colors, grain, light or dark, icons), pinned tabs, nested folders, and Top Apps. Empty folders and duplicate URLs are removed.

7. CLI, Raycast, bookmarks
An optional skill and CLI, installed separately, let Claude Code, Codex, and other coding agents edit Spaces, Favorites, and pins. The Raycast extension has seven commands for tabs, Spaces, and Favorites. Install both from the Guide, under Tools (or at https://github.com/yama662607/Arcline/tree/main/integrations/raycast). Favorites and Space folders are saved in Other Bookmarks / Arcline. Idle temporary tabs are archived.

Permissions
- "Read and change all your data on all websites": Used to show the left-edge hover trigger and sidebar overlay on web pages, and to take a small picture of each tab you view for the Tab Switcher. The pictures stay in memory on your device, are deleted when the tab closes or the browser quits, and are never transmitted. You can turn them off in Settings. Arcline does not extract page text or form values, and does not read passwords or cookies; a picture shows whatever was visible on the page.
- "Read and change your bookmarks": Saves your Favorites, Spaces, and pinned folders under Other Bookmarks / Arcline.
- "Read your browsing history": Searches past visited pages inside the Command Bar new tab alongside your open tabs and bookmarks.

Open source: tell us what you want
Arcline is open source (GPL-3.0). Feature requests, bug reports, and pull requests are all welcome. Is there something from Arc you still miss? Tell us.
Requests and bug reports: https://github.com/yama662607/Arcline/issues
No GitHub account? Use the form: https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform
Source code: https://github.com/yama662607/Arcline

Privacy
Arcline does not make network requests, and it has no analytics.

---

## 日本語ストア掲載文 (`ja` / ローカライズ用)

**拡張機能名**
**Arcline**

**概要（短い説明）** (`48` 文字 / 上限 `132` 文字以内)
Chrome と Brave の縦サイドバー。左端に隠すか、固定するか。タブ、ピン、履歴をまとめて検索。

**詳細な説明**
Arcの機能をあなたのブラウザで。

Arcline は、Chrome と Brave の縦サイドバーです。普段は左端に隠れていて、ホバーで出てきます。`⌃G` で、ブラウザのサイドパネルに固定できます。

オープンソースです。機能のリクエストや追加を、どんどん送ってください（詳しくは一番下）。

主な機能

1. サイドバー（`⌃G`）
普段は幅 0px で、左端をホバーすると出てきます。`⌃G` か左下のボタンで、ブラウザのサイドパネルに固定します。ページを拡大してもサイドバーの大きさは変わりません。`chrome://` と `brave://` では、ブラウザ自身のサイドパネルを使います。

2. コマンドバー（`⌘T`）
どのページでも `⌘T` で開きます。Web 検索（Google、DuckDuckGo、Brave）、開いているタブ、お気に入り、Space のピンとフォルダ、履歴、アーカイブを検索します。サイトの短い名前を入れて Tab を押すと、そのサイトの中を検索できます。

3. タブスイッチャー（⌃Q）
⌃Q を押したままにすると、このウィンドウで最近使ったタブが使った順に並び、その下に Space ごとの行が出ます（1行に9個まで）。一度表示したタブには、ページの画像が付きます（画像は設定でオフにできます）。⌃Q をもう一度押すと次へ進み、行の端まで来ると次の Space の行へ移ります。離すとそのタブへ切り替わります。⌫ で選んでいるタブを閉じます。移動のキーは設定で変えられます。

4. Space の色
Space ごとに、1〜3 色、調和（手動、類似色、補色、トライアド）、鮮やかさ、フィルムの粒子、ライトかダークかを決められます。サイドバーを 2 本指で横にスワイプすると Space が変わります。ページの戻る・進むにはなりません。

5. フォルダ、お気に入り、ピン
フォルダにカーソルを乗せると、右に中身と検索欄が出ます。矢印キーで選んで `Enter` で開きます。お気に入りはドラッグで並べ替えます。開いているピンは `−` でタブだけ閉じ、閉じているピンは `×` で外します。

6. Arc から移す
`StorableSidebar.json` を読み込みます。Space（色、粒子、ライト／ダーク、アイコン）、ピン、ネストしたフォルダ、Top Apps が対象です。空のフォルダと、URL が重複した項目は除きます。

7. CLI、Raycast、ブックマーク
別途入れる Skill と CLI を使うと、Claude Code や Codex などのコーディングエージェントが Space、お気に入り、ピンを編集できます。Raycast 拡張は 7 コマンドで、タブ、Space、お気に入りを扱います。どちらもガイドの「ツール」（または https://github.com/yama662607/Arcline/tree/main/integrations/raycast ）から入れます。お気に入りと Space のフォルダは「その他のブックマーク / Arcline」に保存します。使っていない一時タブはアーカイブします。

権限について
- 「すべてのウェブサイト上のデータの読み取りと変更」: 左端のホバー検知とサイドバー表示、そしてタブスイッチャーに出す、見たタブの小さな画像のために使います。画像は端末のメモリにだけ置き、タブを閉じるかブラウザを終了すると消えます。送信はしません。設定でオフにもできます。ページの文字や入力内容を取り出すことはせず、パスワードや Cookie も読み取りません。画像には、そのとき画面に見えていた内容が写ります。
- 「ブックマークの読み取りと変更」: お気に入り、Space、ピン留めフォルダを「その他のブックマーク / Arcline」に保存します。
- 「閲覧履歴の読み取り」: コマンドバーから過去に開いたページを検索するために使います。

オープンソースです。ご要望をお待ちしています
Arcline はオープンソース（GPL-3.0）です。「こんな機能がほしい」「ここが使いにくい」を、どんどん送ってください。プルリクエストでの機能追加も歓迎します。Arc にあって足りない機能があれば教えてください。
要望・不具合: https://github.com/yama662607/Arcline/issues
GitHub アカウントがない方はフォームから: https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform
ソースコード: https://github.com/yama662607/Arcline

プライバシー
アカウントはありません。通信も、利用統計もありません。

---

**Category** [REQUIRED]: Productivity  
**Single Purpose** [REQUIRED]: Organizes browser tabs, bookmarks, and browsing history into an auto-hiding vertical sidebar with Spaces, a Command Bar on the new tab page, and a keyboard Tab Switcher.  
**Primary Language** [REQUIRED]: English (localized in Japanese via `_locales/ja`)

---

## Graphics & Assets (`1280×800` Ready)

| Asset | Dimensions | Status | EN / Universal Path | JA Path |
| --- | --- | --- | --- | --- |
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `extension/public/icons/icon-128.png` | `extension/public/icons/icon-128.png` |
| Small Promo Tile | 440×280 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-promo-small.png` | — (the store has one tile for all languages) |
| Screenshot 1 — Floating & docked sidebar + folder peek | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-overlay.png` | `release/cws-screenshots/ja/arcline-overlay.png` |
| Screenshot 2 — Tab Switcher (⌃Q held) with page pictures and Space rows | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-tab-switcher.png` | `release/cws-screenshots/ja/arcline-tab-switcher.png` |
| Screenshot 3 — Arc-style unified Command Bar (⌘T) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-command-bar.png` | `release/cws-screenshots/ja/arcline-command-bar.png` |
| Screenshot 4 — Space Theme Studio (Reading theme) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-theme-studio.png` | `release/cws-screenshots/ja/arcline-theme-studio.png` |
| Screenshot 5 — 1-click Arc import (`StorableSidebar.json`) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-arc-import.png` | `release/cws-screenshots/ja/arcline-arc-import.png` |

*(High-DPI originals are not in git. Reference copies are on the Mac Studio at `~/Code/Reference/Arcline/screenshots/` (`en` at the top level, Japanese under `ja/`). Store-size 1280×800 copies from the capture script are under `release/cws-screenshots/`. The CWS listing uses Small Promo Tile + five screenshots: overlay, Tab Switcher, command bar, theme studio, and Arc import. From 1.0.5 the Tab Switcher took the tools poster's slot. All five and the promo tile were captured again on 2026-12-22 (drawn at 2x, exported at 1280×800); the images approved with 1.0.4 are kept in `release/cws-upload-1.0.4/`.)*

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
| `http://*/*`, `https://*/*` (`content_scripts` & `web_accessible_resources`) | host_permissions | Required to inject the lightweight left-edge hover detector (`overlay.js`) and mount the local sidebar overlay frame (`sidepanel.html`) on web pages. The script does not read, modify, or transmit page contents. |
| `<all_urls>` | host_permissions | Required by `chrome.tabs.captureVisibleTab`, which accepts no narrower host permission. Once a tab has been in front for a moment, Arcline captures it and keeps a 480×300 WebP (a few KB to ~20 KB) in `chrome.storage.session` so the Tab Switcher can show the page on its card. Kept in memory only, at most 150 tabs and ~6 MB, deleted when the tab closes or the browser quits, never written to disk or transmitted. Incognito tabs, browser pages, and minimized windows are never captured; local `file:` pages only when the user allows file access. Nothing is taken while Arcline's own sidebar, Command Bar, or switcher covers the page. Adds no new permission warning (same "Read and change all your data on all websites"). The user can turn the pictures off in Settings, which also deletes the ones held; people updating from 1.0.4 are told once in the sidebar. |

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
| 1.0.5 | 2026-12-22 | Tab Switcher (⌃Q held): the tabs used last, most recent first, then one row per Space (nine to a row), with pictures of pages viewed; ⌃Q, Q and Tab go on into the next Space at a row's end, F/B and arrows go around the row, N/P straight up and down; ⌫ or Delete closes the selected tab; Start Guide step to try it. Start Guide gains a Spaces step (make one with +, then go back), mentions ⌃G for keeping the sidebar open, and its Japanese reads more plainly. The Start Guide resumes where it was left and no longer closes the window when it is the last tab. Command Bar: the Enter that confirms a Japanese conversion no longer searches, the list no longer flickers while typing, and every open tab says "Switch to Tab". Pictures are kept in memory only (`chrome.storage.session`), which needs the new `<all_urls>` host permission for `captureVisibleTab` (no new permission warning). The in-page Ctrl+Tab experiment was removed. Page pictures can be turned off in Settings, and a one-time note after the update says they are taken. Switching Spaces has no default key now (⌃⇧←/→ is left to assign); ⌃⇧D stays on Pin/Unpin. Incognito windows no longer reach disk: auto-archive leaves them alone, and what is pinned or grouped there makes no bookmark. | Prepared for submission (package and listing folder ready). Not submitted. |
| 1.0.4 | 2026-12-07 | Folder preview fixes: no flicker when it opens or closes, closes soon after the pointer leaves (and the overlay with it), two-finger Space swipe works while it is open, lines up with its row, does not open for an expanded folder or steal focus from a field. First-run setup creates one Arcline root and one Space. | On GitHub Releases. Submitted to the Chrome Web Store on 2026-12-08, rejected for a keyword list, resubmitted without it the same day; approved and published 2026-12-08. |
| 1.0.3 | 2026-12-03 | GitHub Release of current main. The overlay survives back-forward cache. Favorites reorder by holding an icon. Folder hover opens a preview to the right. An open pin shows minus, a closed pin shows ×. Chrome surfaces share the search-field rim. Raycast can search live tabs, switch Spaces, and pin the active tab. | On GitHub Releases. Not uploaded; superseded by 1.0.4. |
| 1.0.2 | 2026-11-29 | Store package. Includes the 1.0.1 work (Command Bar modes, Ctrl+Tab MRU across Service Worker restarts, Ctrl+G, rebuilt Start Guide, in-extension Guide, Native Messaging CLI bridge), a native Side Panel close that slides with Brave, and a context menu that stays on screen so “Move to another Space” remains visible. | Review approved. |
| 1.0.1 | 2026-11-29 | Prepared, then superseded by 1.0.2 before upload. | Not uploaded. |
| 1.0.0 | 2026-11-24 | Public release: bilingual EN/JA UI (`_locales` + live switcher), 4-step Start Guide onboarding, Arc-style Unified Command Bar New Tab page (fusing open tabs, Favorites, Space pins, browser History, actions, and Site Search shortcuts), global command support + Raycast Extension, AI-ready `arcline` CLI & Skill, zoom-invariant left-edge hover overlay, native Side Panel styling sync, and Space Theme Studio. | Tagged and published on GitHub Releases. |
