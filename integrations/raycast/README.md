# Arcline — Raycast Extension

Control Arcline from **anywhere on macOS or Windows** with global hotkeys: switch to open tabs, search Favorites/Space pins/History, switch Spaces live, or pin your active tab in one keystroke.

<a href="#japanese">日本語セットアップガイド ↓</a>

---

## Commands (7)

| Command | Mode | What It Does |
| --- | --- | --- |
| **Search Arcline Command Bar** | View | Instant search across **live Open Tabs (Switch to Tab ↗)**, Global Favorites (with aliases & Quicklinks), Space Pinned Tabs (with Space filter dropdown), cached Browser History, and Site Search (`g`, `gh`, `yt`, `wiki`, `gpt`, `pplx`, etc.). |
| **Arcline Favorites** | View | Filter Favorites with live `Open ↗` status, bind Raycast Quicklink hotkeys (`⌘L`), or remove Favorites live. |
| **Browse Arcline Spaces** | View | Browse Spaces grouped by folder, switch to any Space (`⌘↵`), promote pins to Favorites, or remove pins live. |
| **Switch Arcline Space** | View | Focus your browser and jump directly into any Space from any app. |
| **Pin Current Tab to Arcline** | No-View | Bind a global hotkey to pin the active browser tab into Arcline with a HUD confirmation. |
| **Add Pin to Arcline Space** | Form | Auto-fills the active browser tab (or clipboard URL) and saves to any Space or Global Favorites. |
| **Open Arcline New Tab** | No-View | Focuses Brave / Chrome and opens a fresh Arcline Command Bar tab. |

---

## How to Install (3 Steps)

Arcline's Raycast extension is distributed directly from this repository (`integrations/raycast`):

1. **Clone & install dependencies** (once):
   ```bash
   git clone https://github.com/yama662607/Arcline.git
   cd Arcline/integrations/raycast
   bun install   # or: npm install && npm run build
   ```
2. **Import into Raycast**:
   - Open **Raycast** → run **Import Extension** → select `<clone-dir>/integrations/raycast`.
   - Open **Raycast Settings → Extensions → Arcline**, pick your **Browser** (`Brave Browser` / `Google Chrome`) and **Profile Directory** (`Default`), and bind global hotkeys (e.g. `⌥ Space` for **Search Arcline Command Bar**).
3. **Enable Live Bridge (Recommended — enables Open Tabs, Switch Space & Live Pinning)**:
   ```bash
   cd ../packages/arcline-cli
   node bin/arcline.mjs bridge install --browser brave   # or --browser chrome
   ```
   Then click **Reload** on Arcline in `brave://extensions` (or `chrome://extensions`). Without the bridge, Raycast still works in read-only local Bookmarks/History mode.

> **Updating later**: `git pull --ff-only && cd integrations/raycast && bun run build`, then reload in Raycast.

---

<a id="japanese"></a>
## 日本語セットアップガイド

どのアプリで作業していても、グローバルホットキー 1 つで Arcline の**開いているタブ切替・お気に入り・Space ピン・履歴検索・Space 切替・現在タブの即ピン留め**を呼び出せる公式 Raycast 拡張です。

### 導入手順（3 ステップ）

1. **リポジトリ取得＆依存インストール**（初回のみ）：
   ```bash
   git clone https://github.com/yama662607/Arcline.git
   cd Arcline/integrations/raycast
   bun install   # Bun がない場合: npm install && npm run build
   ```
2. **Raycast へ読み込み**：
   - **Raycast** を開き、**Import Extension** から `<クローン先>/integrations/raycast` フォルダを選択します。
   - **Raycast 設定 → Extensions → Arcline** で **Browser**（Brave / Chrome）と **Profile Directory**（通常 `Default`）を選び、**Search Arcline Command Bar** 等に好きなホットキー（例: `⌥ Space`）を割り当てます。
3. **ライブ連携（おすすめ：開いているタブ検索・Space 切替・ライブピン留めを有効化）**：
   ```bash
   cd ../packages/arcline-cli
   node bin/arcline.mjs bridge install --browser brave   # Chrome の場合は --browser chrome
   ```
   実行後、`brave://extensions`（または `chrome://extensions`）で Arcline を再読み込みすればライブ連携が有効になります（※未導入でもローカルのブックマーク／履歴検索はそのまま使えます）。

> **アップデート方法**: `git pull --ff-only && cd integrations/raycast && bun run build`
> **AI エージェントで自動導入**: Arcline 拡張内の「ガイド → ツール」にあるプロンプトを Claude Code / Codex / Antigravity に貼るだけでも導入できます。
