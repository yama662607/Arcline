# Chrome Web Store Listing — Arcline (`1.0.2`)

> Last Updated: 2026-11-29  
> Chrome Web Store: **1.0.2 submitted** on 2026-11-29. **Review approved.**

Arcline ships with `_locales/en` and `_locales/ja` inside the extension bundle (`"default_locale": "en"`). Below is the complete store listing copy in **both English and Japanese**, along with permission justifications, data disclosures, and `1280×800` asset inventory.

---

## English Store Listing (`en`)

**Extension Name** [REQUIRED]
`__MSG_extName__` → **Arcline**

**Short Description** [REQUIRED] (`<= 132` chars; `119` chars in `_locales/en/messages.json`)
Arc-style floating & docked sidebar for Chrome/Brave. Unified Command Bar, Space themes, 1-click Arc import & AI Skill.

**Detailed Description** [REQUIRED]
Arcline brings an Arc Browser-inspired vertical sidebar, unified Command Bar, Space themes, 1-click Arc import, and AI Agent Skill support to Chrome and Brave — lightweight and bilingual (English & Japanese).

Key Features

1. Floating Overlay & Docked Sidebar (`⌃G`)
Switch freely between a 0px auto-hiding floating overlay (hover the left edge to slide out) and a persistent docked browser Side Panel with `⌃G` or the bottom-left dock button. Zoom-invariant UI, automatic background frame unloading to save RAM, and seamless native Side Panel fallback on `chrome://` and `brave://` pages.

2. Arc-Style Unified Command Bar (`⌘T`)
Press `⌘T` on any page to search across everything in one place: normal web search (Google, DuckDuckGo, or Brave), open tabs ("Switch to Tab"), Global Favorites, Space pins and folders, browser History, archived tabs, and Site Search shortcuts (`gh `, `yt `, `wiki `, `gpt `, `pplx `, `g ` + Tab).

3. Arc-Style Space Theme Studio & Two-Finger Swipe
Customize each Space with 1–3 point color gradients, harmony modes (Free / Analogous / Complementary / Triadic), vibrancy, subtle film grain, and per-Space Light or Dark mode. Swipe horizontally with two fingers on the sidebar to switch Spaces without triggering browser Back/Forward.

4. Folder Hover Preview, Direct Favorite Reordering & Pin Controls
Hover any folder to preview its contents and search inside it (`Arrow` + `Enter`) right beside the sidebar. Hold and drag Global Favorites directly to reorder them with smooth tile motion, unload open pins with `−`, or remove closed pins with `×`.

5. 1-Click Arc Import (`StorableSidebar.json`)
Bring your Arc setup over in one click: Spaces (including theme gradients, grain, Light/Dark, and icons), pinned tabs, nested folders, and Top Apps (Favorites) are imported with automatic cleanup of empty folders and duplicates.

6. AI Agent Skill, Raycast Extension & Native Bookmark Storage
Edit Spaces, Favorites, and pins from AI coding agents (Claude Code, Codex, Antigravity) using the bundled Agent Skill and CLI, or jump to your open tabs, Spaces, and Favorites from any app via the official Raycast extension (7 commands). Install both from the in-extension Guide ("Tools" tab) or at https://github.com/yama662607/Arcline/tree/main/integrations/raycast. All Favorites and Space folders are stored in your browser's native bookmarks ("Other Bookmarks / Arcline") so nothing is lost across restarts, with automatic archiving for idle tabs.

Permissions Used (100% Local)
- "Read and change all your data on all websites": Used solely to display the left-edge hover trigger and sidebar overlay on web pages. Page content is never read or transmitted.
- "Read and change your bookmarks": Saves your Favorites, Spaces, and pinned folders under Other Bookmarks / Arcline.
- "Read your browsing history": Searches past visited pages inside the unified Command Bar new tab alongside your open tabs and bookmarks.

Privacy & Support
Arcline makes zero outbound network requests and includes no analytics or tracking. Report issues or feedback at https://github.com/yama662607/Arcline/issues

---

## 日本語ストア掲載文 (`ja` / ローカライズ用)

**拡張機能名**
**Arcline**

**概要（短い説明）** (`61` 文字 / 上限 `132` 文字以内)
フローティングと固定サイドバー両対応のArc風タブ管理。横断コマンドバー、Spaceテーマ編集、AI Skill・Arc移行対応。

**詳細な説明**
Arcline は、Arc Browser の縦型サイドバー・横断コマンドバー・Space テーマ編集・Arc ワンクリック移行・AI Agent Skill 連携を Chrome / Brave で実現するオープンソース拡張機能です。

主な機能

1. フローティング ＆ 固定サイドバー両対応（`⌃G`）
普段は幅 0px で隠れて左端ホバーで出現する「フローティング」と、ブラウザのサイドパネルに常駐する「固定サイドバー」を `⌃G` または左下ボタンでワンタッチ切替できます。ページの拡大・縮小でも UI サイズが崩れず、`chrome://` や `brave://` ページでもネイティブサイドパネルにシームレス連携します。

2. Web 検索・タブ・ピン・お気に入り・履歴を横断する Arc 風コマンドバー（`⌘T`）
どのページ上でも `⌘T` でコマンドバーが展開し、通常の Web 検索（Google / DuckDuckGo / Brave）に加えて、開いているタブへの切替、共通お気に入り、Space のピン留め／フォルダ、閲覧履歴、アーカイブ、サイト内検索チップ（`gh` / `yt` / `wiki` / `gpt` / `pplx` / `g` + Tab）を 1 か所から横断検索できます。

3. Arc 風 Space テーマスタジオ ＆ 2 本指横スワイプ切替
Space ごとに 1〜3 色のグラデーション配置、調和モード、鮮やかさ、フィルム粒子ノイズ、ライト／ダークを自在に編集できます。サイドバー上のトラックパッド 2 本指横スワイプで、Web ページの戻る／進むと競合せず Space を往復できます。

4. フォルダホバープレビュー ＆ お気に入り直接並べ替え ＆ ピン操作
フォルダにカーソルを乗せると右外側に中身と検索欄が展開し、そのまま絞り込んで `Enter` で即開けます。共通お気に入りはタイルをつかんで直接並べ替えられ、開いているピンは `−` でタブのみ閉じ、閉じているピンは `×` でピン解除できます。

5. Arc からのワンクリック移行（`StorableSidebar.json`）
Arc の Space（色・粒子・ライト／ダーク・アイコン含む）・ピン留め・ネストフォルダ・Top Apps（お気に入り）を 1 クリックで一括取り込み。空フォルダや重複 URL も自動で整理します。

6. AI Agent Skill・Raycast 拡張 ＆ 標準ブックマーク保存
同梱の Agent Skill・CLI により、Claude Code / Codex / Antigravity などの AI エージェントから Space・お気に入り・ピンを直接編集可能。公式 Raycast 拡張（7 コマンド：開いているタブ切替・Space 切替・現在タブの即ピン留め等）で他のアプリ作業中でも Arcline を自在に操作できます（拡張内の「ガイド → ツール」または https://github.com/yama662607/Arcline/tree/main/integrations/raycast から簡単導入）。データはブラウザ標準ブックマーク（「その他のブックマーク / Arcline」）に保存されるため再起動や更新でも消えず、一時タブの自動アーカイブにも対応しています。

プライバシーについて
Arcline はアカウント登録不要・外部サーバーへの通信や利用統計の収集を一切行わず、すべてデバイス内で完結します。

サポート・ご要望: https://github.com/yama662607/Arcline/issues

---

**Category** [REQUIRED]: Productivity  
**Single Purpose** [REQUIRED]: Organizes browser tabs, bookmarks, and browsing history into an auto-hiding vertical sidebar with Spaces and a unified Command Bar new tab page.  
**Primary Language** [REQUIRED]: English (localized in Japanese via `_locales/ja`)

---

## Graphics & Assets (`1280×800` Ready)

| Asset | Dimensions | Status | EN / Universal Path | JA Path |
| --- | --- | --- | --- | --- |
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `extension/public/icons/icon-128.png` | `extension/public/icons/icon-128.png` |
| Small Promo Tile | 440×280 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-promo-small.png` | `release/cws-screenshots/ja/arcline-promo-small.png` |
| Screenshot 1 — Floating & docked sidebar + folder peek | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-overlay.png` | `release/cws-screenshots/ja/arcline-overlay.png` |
| Screenshot 2 — Arc-style unified Command Bar (⌘T) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-command-bar.png` | `release/cws-screenshots/ja/arcline-command-bar.png` |
| Screenshot 3 — Space Theme Studio (Reading theme) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-theme-studio.png` | `release/cws-screenshots/ja/arcline-theme-studio.png` |
| Screenshot 4 — 1-click Arc import (`StorableSidebar.json`) | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-arc-import.png` | `release/cws-screenshots/ja/arcline-arc-import.png` |
| Screenshot 5 — AI Agent Skill & Raycast poster | 1280×800 PNG | ✅ Ready | `release/cws-screenshots/en/arcline-tools.png` | `release/cws-screenshots/ja/arcline-tools.png` |

*(High-DPI originals are not in git. Reference copies are on the Mac Studio at `~/Code/Reference/Arcline/screenshots/` (`en` at the top level, Japanese under `ja/`). Store-size 1280×800 copies from the capture script are under `release/cws-screenshots/`. The CWS listing uses Small Promo Tile + five screenshots: overlay, command bar, theme studio, Arc import, and tools.)*

---

## Permissions Justification

| Permission | Type | Justification |
| --- | --- | --- |
| `sidePanel` | permissions | Required to display the Arcline vertical sidebar inside Chrome's native Side Panel on restricted pages (`chrome://`, `brave://`) and when toggled via toolbar click or keyboard shortcut. |
| `tabs` | permissions | Required to list open tabs in the sidebar and Command Bar, focus/switch active tabs across windows, display audio playback status, mute/unmute tabs, and manage Space tabs. |
| `tabGroups` | permissions | Required to bind each workspace Space to a native browser Tab Group so tabs remain isolated per Space and collapse when switching Spaces. |
| `bookmarks` | permissions | Required to persist Global Favorites, Spaces, pinned tabs, and nested folders inside `Other Bookmarks / Arcline` so user data survives browser restarts. |
| `history` | permissions | Required to query local browsing history inside Arcline's unified Command Bar New Tab page so users can find and reopen previously visited URLs alongside open tabs and Favorites. Never leaves the device. |
| `storage` | permissions | Required to save user preferences (language, theme, search engine, hover timing), Space themes, open folder states, archive history (`chrome.storage.local`), and ephemeral tab bindings (`chrome.storage.session`) locally. |
| `alarms` | permissions | Required to run periodic checks every 30 minutes to auto-archive idle temporary tabs without keeping a persistent background service worker alive. |
| `favicon` | permissions | Required to render cached website icons locally using the browser's built-in `_favicon` endpoint with zero third-party network calls. |
| `nativeMessaging` | permissions | Required only for the optional local CLI bridge (`com.arcline.bridge`) on this computer. It exchanges bookmarks and settings with the Arcline CLI. It makes no network connection and does not run unless the user installs the native host. |
| `http://*/*`, `https://*/*` (`content_scripts` & `web_accessible_resources`) | host_permissions | Required to inject the lightweight left-edge hover detector (`overlay.js`) and mount the local sidebar overlay frame (`sidepanel.html`) on web pages. Never reads, modifies, or transmits page contents. |

---

## Privacy & Data Use

- **Does the extension collect user data?** **No**
- **Data is NOT sold to third parties**: `[x]`
- **Data is NOT used for purposes unrelated to the extension's core functionality**: `[x]`
- **Data is NOT used for creditworthiness or lending purposes**: `[x]`
- **Remote Code**: No remote code used.
- **Privacy Policy URL**: `https://github.com/yama662607/Arcline/blob/main/PRIVACY.md`
- **Homepage / Support URL**: `https://github.com/yama662607/Arcline` / `https://github.com/yama662607/Arcline/issues`

## Version History

| Version | Date | Changes | Status |
| --- | --- | --- | --- |
| 1.0.2 | 2026-11-29 | Store package. Includes the 1.0.1 work (Command Bar modes, Ctrl+Tab MRU across Service Worker restarts, Ctrl+G, rebuilt Start Guide, in-extension Guide, Native Messaging CLI bridge), a native Side Panel close that slides with Brave, and a context menu that stays on screen so “Move to another Space” remains visible. | Review approved. |
| 1.0.1 | 2026-11-29 | Prepared, then superseded by 1.0.2 before upload. | Not uploaded. |
| 1.0.0 | 2026-11-24 | Public release: bilingual EN/JA UI (`_locales` + live switcher), 4-step Start Guide onboarding, Arc-style Unified Command Bar New Tab page (fusing open tabs, Favorites, Space pins, browser History, actions, and Site Search shortcuts), global command support + Raycast Extension, AI-ready `arcline` CLI & Skill, zoom-invariant left-edge hover overlay, native Side Panel styling sync, and Space Theme Studio. | Tagged and published on GitHub Releases. |
