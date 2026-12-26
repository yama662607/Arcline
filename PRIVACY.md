# Privacy Policy for Arcline

**Last Updated**: 2026-12-27  
*[日本語での概要は下部に記載しています / Japanese summary below](#privacy-ja)*

Arcline is a local, open-source browser extension for Chrome and Brave. Tabs, bookmarks, and history stay in your browser profile.

## 1. Data Collection

**Arcline does not collect, store on remote servers, transmit, or sell any personal data, browsing history, usage telemetry, or analytics.**

- **No network requests**: Arcline does not call external servers (`fetch`, `XMLHttpRequest`, `WebSocket`, or beacons).
- **No analytics**: Arcline does not include Google Analytics, Sentry, or third-party tracking SDKs.
- **Left-edge script (`overlay.js`)**: On `http` and `https` pages, Arcline loads `overlay.js`. The script watches for the pointer near the left edge and shows the sidebar. When you dock the sidebar beside the page, it adjusts local CSS layout styles (`padding-left`, viewport units, width media queries, and overflowing fixed/flex boxes) so the page stays clear of the sidebar, and restores them when undocked. It also sees key presses, to run Arcline's own keys (the Tab Switcher, Escape for the Command Bar, shortcuts you set for Favorites). Nothing you type is recorded or sent. It does not extract page text, forms, passwords, or cookies. You can turn the hover off in Settings.

## 2. How Data Is Stored Locally

All data remains inside your browser profile on your device:

- **Browser Bookmarks (`chrome.bookmarks`)**: Favorites, Spaces, pinned tabs, and nested folders are saved under `Other Bookmarks / Arcline`.
- **Browser History (`chrome.history`, read-only)**: When you search in the Command Bar, Arcline reads matching history in the browser. It does not copy history to a server.
- **Local Extension Storage (`chrome.storage.local`)**: Stores preferences (theme, language, search engine, hover sensitivity, two-finger swipe toggle, onboarding state), Space themes and icons, open folder IDs, and archived tab entries. Arcline does not use `chrome.storage.sync`.
- **Session Storage (`chrome.storage.session`)**: Holds ephemeral in-memory mappings between live tab IDs, Tab Group IDs, and bookmarked pins during the active browser session.
- **Tab Switcher previews (`chrome.storage.session`)**: Once a tab has been in front for a moment, Arcline takes a small picture of it (480×300) so the Tab Switcher can show the page on its card. Pictures stay in memory only: never written to disk, never sent anywhere, deleted when the tab closes or the browser quits, at most 150 tabs. Incognito tabs and browser pages are never captured (local `file:` pages only if you allow file access). Web pages cannot read them. Arcline does not read the page's text or forms to make them. You can turn the pictures off in Settings (Hover & Gestures), which also deletes the ones held.

## 3. Permissions Used & Justifications

| Permission | Purpose |
| --- | --- |
| `sidePanel` | Displays the Arcline sidebar inside Chrome/Brave's native Side Panel on internal pages (`chrome://`, `brave://`) or via keyboard shortcut / toolbar icon. |
| `tabs` | Lists open tabs across windows, displays titles/URLs/audio states, focuses/switches tabs, mutes audio, and opens/closes tabs within Spaces. |
| `tabGroups` | Maps each Space to a native browser Tab Group so tabs remain organized per Space. |
| `bookmarks` | Persists Global Favorites, Spaces, pinned tabs, and nested folders under `Other Bookmarks / Arcline`. |
| `history` | Queries local browser history read-only inside the Command Bar New Tab page so users can jump back to past pages from one search box. Never transmitted off-device. |
| `storage` | Stores preferences, themes, open folder states, archive history (`chrome.storage.local`), and session tab bindings (`chrome.storage.session`) locally. |
| `alarms` | Runs periodic background checks every 30 minutes to auto-archive inactive temporary tabs without keeping a background page running. |
| `favicon` | Displays cached site favicons locally via the browser's built-in `_favicon` endpoint without contacting third-party servers. |
| `nativeMessaging` | Talks to the optional Arcline CLI if you install it on your computer, so it can read and organize your Spaces and bookmarks. Nothing leaves the device. |
| `http://*/*`, `https://*/*` | Mounts the local left-edge hover trigger (`overlay.js`) and extension-origin sidebar overlay (`sidepanel.html`), and adjusts local CSS layout when the sidebar is docked beside the page. Does not extract or transmit page data. |
| `<all_urls>` | Takes the Tab Switcher previews above (`chrome.tabs.captureVisibleTab` requires this permission). |

## 4. Arc Import, Export, CLI & Raycast Integrations

Arc import, export, the CLI, and the Raycast extension read and write local profile files. They do not add network calls.

## 5. Contact

Questions or privacy inquiries: https://github.com/yama662607/Arcline/issues

---

<a id="privacy-ja"></a>
## プライバシーポリシー概要（日本語）

- **収集・外部送信なし**: 収集も外部送信もしません。アクセス解析やトラッキングも入れていません。
- **固定表示時のレイアウト調整**: サイドバーをページ内に固定している間だけ、ページが重ならないよう端末内で CSS の配置（余白・幅・メディアクエリ等）を調整し、解除すると元に戻します。本文や入力内容、パスワード、Cookie は取り出さず、送信もしません。
- **キー入力**: ページ上では、Arcline のキー操作（タブスイッチャー、コマンドバーを閉じる Esc、お気に入りに設定したショートカット）に反応するためにキー入力を見ます。入力した内容は記録も送信もしません。
- **CLI との連携（`nativeMessaging`）**: 任意で入れる Arcline CLI と、端末の中だけでやり取りします。
- **履歴権限（`history`）の用途**: 新規タブの検索で、ブラウザ内の履歴を読み取り専用で参照します。外には送りません。
- **タブスイッチャーの画像**: 見たタブの小さな画像（480×300）をタブスイッチャーのカードに表示するため、メモリ上にだけ保持します。ディスクには書かず、送信もせず、タブを閉じるかブラウザを終了すると消えます（最大 150 タブ）。シークレットウィンドウとブラウザのページは撮りません。設定（ホバー＆ジェスチャー）でオフにでき、その時点で保持中の画像も消します。
- **ブックマーク・ローカル保存**: お気に入り、Space、ピン、テーマ設定、自動アーカイブは端末内の `chrome.bookmarks` と `chrome.storage.local` / `session` に保存します。
- **お問い合わせ**: https://github.com/yama662607/Arcline/issues
