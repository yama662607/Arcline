# Arcline — Raycast Extension

Raycast commands for Arcline on macOS and Windows. Search tabs, Favorites, pins, and history. Switch Spaces, or pin the current tab.

<a href="#japanese">日本語セットアップガイド ↓</a>

---

## Commands (7)

| Command | Mode | What It Does |
| --- | --- | --- |
| **Search Arcline Command Bar** | View | Search open tabs, Favorites, Space pins, cached history, and site prefixes (`g`, `gh`, `yt`, `wiki`, `gpt`, `pplx`). |
| **Arcline Favorites** | View | Filter Favorites, open one, assign a Quicklink hotkey (`⌘L`), or remove one. |
| **Browse Arcline Spaces** | View | Browse Spaces grouped by folder, switch to a Space (`⌘↵`), promote pins to Favorites, or remove a pin. |
| **Switch Arcline Space** | View | Focus the browser and switch to a Space. |
| **Pin Current Tab to Arcline** | No-View | Pin the active tab. Raycast shows a short confirmation. |
| **Add Pin to Arcline Space** | Form | Prefills the active tab (or clipboard URL) and saves it to a Space or Favorites. |
| **Open Arcline New Tab** | No-View | Focuses Brave or Chrome and opens a Command Bar tab. |

---

## Install (3 Steps)

Arcline's Raycast extension lives in this repository (`integrations/raycast`):

1. **Clone & install dependencies** (once):
   ```bash
   git clone https://github.com/yama662607/Arcline.git
   cd Arcline/integrations/raycast
   bun install   # or: npm install && npm run build
   ```
2. **Import into Raycast**:
   - Open **Raycast** → run **Import Extension** → select `<clone-dir>/integrations/raycast`.
   - Open **Raycast Settings → Extensions → Arcline**, pick your **Browser** (`Brave Browser` / `Google Chrome`) and **Profile Directory** (`Default`), and bind hotkeys (e.g. `⌥ Space` for **Search Arcline Command Bar**).
3. **Enable the local bridge**:
   Install the local bridge if you want open tabs, Space switching, and pinning. Bookmarks and history work without it.
   ```bash
   cd ../packages/arcline-cli
   node bin/arcline.mjs bridge install --browser brave   # or --browser chrome
   ```
   Then click **Reload** on Arcline in `brave://extensions` (or `chrome://extensions`).

> **Updating later**: `git pull --ff-only && cd integrations/raycast && bun run build`, then reload in Raycast.

---

<a id="japanese"></a>
## 日本語セットアップガイド

他のアプリから Arcline を操作する Raycast 拡張です。タブ、お気に入り、ピン、履歴、Space の切り替え、現在のタブのピン留めができます。

### 導入手順（3 ステップ）

1. **リポジトリ取得と依存インストール**（初回のみ）：
   ```bash
   git clone https://github.com/yama662607/Arcline.git
   cd Arcline/integrations/raycast
   bun install   # Bun がない場合: npm install && npm run build
   ```
2. **Raycast へ読み込み**：
   - **Raycast** を開き、**Import Extension** から `<クローン先>/integrations/raycast` フォルダを選択します。
   - **Raycast 設定 → Extensions → Arcline** で **Browser**（Brave / Chrome）と **Profile Directory**（通常 `Default`）を選び、**Search Arcline Command Bar** などに好きなホットキー（例: `⌥ Space`）を割り当てます。
3. **ライブ連携の有効化**：
   開いているタブ、Space の切り替え、ピン留めにはライブ連携が要ります。未導入でもブックマークと履歴の検索は使えます。
   ```bash
   cd ../packages/arcline-cli
   node bin/arcline.mjs bridge install --browser brave   # Chrome の場合は --browser chrome
   ```
   実行後、`brave://extensions`（または `chrome://extensions`）で Arcline を再読み込みします。

> **アップデート**: `git pull --ff-only && cd integrations/raycast && bun run build`
> **エージェント導入**: [docs/agent-install.md](../../docs/agent-install.md)
