# Arcline — Mac Studio 引き継ぎドキュメント

**作成日**: 2026-11-24  
**状態**: 版と公開状況は `AGENTS.md` と `extension/public/manifest.json`、最新の作業状況は [HANDOFF_2026-12-13.md](HANDOFF_2026-12-13.md) を見る。この文書には書かない。
**ブランチ**: `main`（`origin/main` へ push 済み。今後の新機能開発は `main` から都度ブランチを切って実施）  
**リポジトリ**: `https://github.com/yama662607/Arcline`（公開済み）  
**バージョン表記ポリシー**: `v2` 表記は入れない。拡張の版は `extension/public/manifest.json` で管理する。CLI パッケージとポータブル書き出し形式（`format: "arcline"`, `version: "1.0.0"`）は **1.0.0** のまま別管理する。
**対象ブラウザ**: **Brave Browser**（ネイティブタブ完全 0px 非表示対応）＋ Chrome / Chromium 互換

---

## 1. ミッションとプロダクト要件（確定事項）

Arc Browser の唯一無二のサイドバー体験を、**超軽量・低メモリ・一流エンジニアが見ても妥協のない OSS 品質** の Manifest V3 拡張機能としてゼロから作り上げたものが **Arcline**。

1. **全 Space 共通 Global Favorites Grid**: どの Space からでもアクセスできる 4 列×48px タイル（`Other Bookmarks/Arcline/Favorites` に永続化）。
2. **Space 別ピン留めタブ＆ネストフォルダ**: Space ごとのブックマークツリー、折りたたみフォルダ内の開いているタブ表示、インラインリネーム、元 URL 復元、ピン留めを残したアンロード、フル D&D（並び替え・フォルダ移動・Space 間移動）。
3. **一時タブ（Today）＋自動アーカイブ**: ネイティブ Tab Groups で Space 分離＋MV3 `chrome.alarms` による自動アーカイブ＆検索復元。
4. **左端ホバー自動表示（オートハイド）＋ネイティブ Side Panel ハイブリッド**:
   - 通常は完全非表示（0px）。
   - `http(s)://` ページでは Vanilla JS（**`dist/overlay.js`。React ゼロ、ES import ゼロの IIFE**）が左端ホバーを検知し、初回ホバー時のみ拡張オリジン `iframe`（`sidepanel.html?mode=overlay`）を遅延ロードしてすりガラス表示（`backdrop-filter: blur(28px)`）。バックグラウンドタブは 400ms 後に自動アンロードして RAM を解放。
   - `chrome://`・`brave://`・New Tab ページではネイティブ `chrome.sidePanel` へフォールバック。
   - 固定表示（`settings.sidebarDocked`、`⌃G`）はページの中に描く。ルートの padding でページを右に寄せ、それに従わない箱（`position: fixed`、`100vw` など）を `content/page-fit.ts` が、スタイルシートのメディアクエリと `vw` を `content/sheet-fit.ts` が直す。ページ移動では、固定表示の設定を読み終えてサイドバーを描けるまで（ホスト作成後は最長 150ms、全体の上限は 1000ms）`content/first-paint.ts` が最初の描画を待たせる。その間ブラウザは前のページを映し続ける。画面全体を覆う層（MUI の Popover、Angular CDK など。操作後に新しく開く全画面 fixed 層も含む）は動かさず padding を足す。中のメニューがウィンドウ座標で置かれるため。サイドバーの frame は、開いた後に content script から message でトークンを受け取る（URL に入れるとページから読め、ページが自分で frame を作れてしまう）。Space の色も同じ理由で closed shadow root の中に描く。margin でなく padding なのは、メニューの位置を計算するスクリプトがルートの左端を 0 とみなすため。
5. **本物の Arc 実画面忠実 UI ＆ パワーアップ版 Space テーマスタジオ**:
   - マットチャコール（`Main`）＋低彩度スモーキーグラデーション＋プロシージャル SVG `feTurbulence` フィルム粒子ノイズ。
   - 1〜3 色マルチノード 2D カラーオービット、調和モード（自由／類似色／補色／3色調和）、Hex 直接入力、波型「鮮やかさ」スライダー、回転式ドット「粒子」ダイヤル、Space 別外観（自動／ライト／ダーク）、1 クリックプリセット。
6. **1 クリック Arc `StorableSidebar.json` インポーター**:
   - Top Apps → Favorites、Spaces（名前・テーマグラデーション・`noiseFactor`・`intensityFactor`・`light/dark`・`iconType`）・ピン留め・フォルダを一括取り込み。空フォルダ・Google 検索 URL・重複 URL・壊れた iOS ローカルパスを自動整理。
7. **AI 完全自動検証（実機手動デバッグからの脱却）**:
   - 静的解析 + Vitest+ 実機 Brave の `chrome.developerPrivate` 診断（ライブ reload 2 回）+ Playwright 実マウス E2E+ 本物 `StorableSidebar.json` 自動ビジュアル比較撮影（`scripts/dev.sh visual-arc`）。

---

## 2. Mac Studio での最速環境セットアップ（1〜2 分）

```bash
# 1. リポジトリ取得（既存なら pull）
cd ~/Code/Projects
git clone https://github.com/yama662607/Arcline.git  # 既存ならスキップ
cd ~/Code/Projects/Arcline
git pull origin main

# 2. 依存導入＆参考 OSS リポジトリ（refs/ は gitignore 済み）を取得
scripts/dev.sh setup
scripts/dev.sh setup-refs

# 3. 全品質ゲート＆実機 Brave 検証を実行
scripts/verify.sh quick             # Biome format/lint + tsc + Vitest
scripts/verify.sh ui            # MV3 ビルド、実機診断、再読み込み2回、Playwright E2E

# 4. （Mac Studio に Arc の StorableSidebar.json がある場合）実データ比較スクショ撮影
scripts/dev.sh visual-arc
# 画面に Brave ウィンドウを出して動きを見たい場合:
ARCLINE_HEADED=1 scripts/dev.sh visual-arc
```

> **注意**: Brave が Mac Studio に未インストールの場合は `brew install --cask brave-browser` で導入するか、Chromium で検証する場合は `pnpm --dir extension exec playwright install chromium && ARCLINE_BROWSER=chromium scripts/verify.sh e2e` で実行できます。

### Brave 側での読み込み＆ 0px ネイティブタブ非表示手順
1. `brave://extensions` → デベロッパーモード ON →「パッケージ化されていない拡張機能を読み込む」→ `~/Code/Projects/Arcline/extension/dist` を選択。
2. `brave://settings/appearance`:
   - **サイドバー → サイドバーを表示**: **「しない（Never）」**
   - **タブ → 垂直タブを使用**: **ON**
   - **最小化時に完全に隠す（Hide completely when minimized）**: **ON**
   - **右側に表示（Show on the right）**: **ON**（※Brave の仕様で「最小化時に完全に隠す」を ON にするとホバー展開が強制 ON になるため、ネイティブ垂直タブを右端 0px に逃がすことで左端を 100% Arcline 専用にする）
   - （推奨）**垂直タブ使用時にタイトルバーを表示（Show title bar）**: **OFF**
   - **サイドパネル配置**: **「左」**
3. 左上の緑ボタン（全画面ボタン）のすぐ右隣にある **最小化（折りたたみ）ボタン `◧`** をクリック → ネイティブタブバーが完全 0px になります。

### 生 Brave タブへ AI から直接繋ぐ（`playwright-extension` MCP）
- Brave に Chrome ウェブストアの **Playwright MCP Bridge**（`https://chromewebstore.google.com/detail/playwright-mcp-bridge/mmlmfjhmonkocbjadbfplnigmagldckm`）を入れると、Antigravity の `playwright-extension` MCP から常用 Brave の任意タブに直接接続してホバー操作・撮影・コンソール検査ができます。

---

## 3. アーキテクチャ全体像

```text
Arcline/
├── assets/icon-master.png                    # 生成マスターアイコン (1254x1254 RGBA, git管理)
├── docs/HANDOFF_STUDIO.md                    # 本引き継ぎ書
├── scripts/                                  # verify.sh / build.sh / dev.sh / release.sh
├── README.md / PRIVACY.md / CONTRIBUTING.md  # OSS 公開向けドキュメント
├── .github/workflows/ci.yml                  # CI (Biome + tsc + Vitest + Chromium check-extension + E2E)
└── extension/
    ├── public/
    │   ├── manifest.json                     # MV3 (版の正本; sidePanel, tabs, tabGroups, bookmarks, storage, alarms, favicon, history, nativeMessaging)
    │   └── icons/icon-{16,32,48,128}.png     # 生成アイコン（左サイドバー rail + arc デザイン）
    ├── vite.config.ts                        # 各ページ（sidepanel / command-bar / empty-space / onboarding / guide / tab-switcher）
    ├── vite.background.config.ts             # Service Worker のビルド
    ├── vite.overlay.config.ts                # overlay.js 専用 IIFE ビルド（ES import ゼロ）
    ├── scripts/                              # 実機診断・スクショ・ストア提出
    ├── tests/e2e/                            # Playwright。fixtures.ts がブラウザ・プロファイル・サーバを用意する
    └── src/
        ├── core/                             # 純粋ロジック。Vitest は core/tests/
        │   ├── types.ts / settings.ts        # 共有型と Command、設定の既定値と clamp
        │   ├── derive.ts / snapshot.ts       # Snapshot -> SidebarState 派生
        │   ├── colors.ts / space-theme.ts / space-icons.ts / space-update.ts
        │   ├── edge-hover.ts / overlay-continuity.ts / space-swipe.ts   # ホバーとスワイプのステートマシン
        │   ├── command-bar.ts / new-tab-routing.ts                     # 候補の収集と順位付け、⌘T の行き先
        │   ├── tab-switcher.ts / tab-previews.ts
        │   ├── shortcut-keys.ts / platform.ts / ime.ts
        │   ├── archive.ts / arc-import.ts / update-notice.ts
        │   └── i18n.ts / messages/           # 英語と日本語の辞書
        ├── background/                       # 単一書き込み層（Service Worker）
        │   ├── index.ts                      # MV3 イベント登録
        │   ├── engine.ts / queue.ts / *-commands.ts  # Command の直列化と領域ごとの処理
        │   ├── reconcile.ts / groups.ts / context.ts
        │   ├── runtime-router.ts / runtime-routes.ts / frame-tokens.ts  # 拡張内メッセージの検査と処理
        │   ├── native-bridge.ts / bridge-*.ts  # CLI / Raycast からの Native Messaging
        │   ├── command-bar-tabs.ts / shortcut-sync.ts
        │   └── tab-switcher-host.ts / tab-previews.ts
        ├── content/overlay.ts                # 全ページに入る Vanilla JS。サイドバー・Command Bar・Tab Switcher の枠
        ├── sidepanel/                        # サイドバー本体（React + Tailwind）。components/、hooks/
        ├── empty-space/                      # 新しいタブと Command Bar の UI
        ├── command-bar/                      # モーダル Command Bar の入口
        ├── tab-switcher/                     # Tab Switcher の表示（Vanilla JS）
        ├── onboarding/ / guide/              # Start Guide とガイドページ
        └── shared/                           # 複数ページと Service Worker で使うもの（storage.ts、root.ts、api.ts、i18n.tsx、debug-log.ts、frame-auth.ts、wallpapers.ts など）
```

---

## 4. ハマりポイント＆設計上の重要知見（必読）

1. **MV3 `content_scripts` は ES `import` 不可**: `overlay.js` は必ず `extension/vite.overlay.config.ts` で独立 IIFE としてビルドする。`vite.config.ts` のマルチエントリに混ぜると Rollup が共有チャンク `import` を吐いて即 `SyntaxError` になる。
2. **OOPIF（クロスオリジン拡張 iframe）ホバー境界**: `http(s)` ページ上の `.arcline-panel` から拡張オリジン `iframe` へマウスが入る際、Chromium は親側 `panel` で `pointerleave` を発火することがある。`use-sidebar-host.ts` からの `arcline:overlay-enter` / `leave` postMessage と左ガター許容の両方で防いでいる。
3. **`.arcline-grain-layer` と `position: fixed` アンカー**: `.arcline-shell > *` に一括で `position: relative` を付けると、Native Popover コンテキストメニューの `.menu-anchor`（`position: fixed`）が上書きされて画面外へ飛び出す。粒子オーバーレイは `z-index: 20; pointer-events: none; mix-blend-mode: overlay` 単体で乗せること。
4. **Brave `Preferences` の書き戻し**: Brave 起動中に `Default/Preferences` を書き換えても終了時に上書きされる。GUI（`brave://settings/appearance`）で変更するのが最も確実。
5. **Arc `StorableSidebar.json` の実データ仕様**:
   - 音符アイコン名は `musicNote` ではなく **`musicalNote`**。未知の英語識別子が下部バーへ文字列として漏れないよう `SpaceGlyph` にガードを入れ済み。
   - `Main` Space の `blendedSingleColor` は `rgb(0,0,0)`。そのまま暗くミックスすると `#070708` の真っ黒になるため、`space-theme.ts` でニュートラルダークの下限を Arc 本家マットチャコール（`#222224 → #1c1c1e`）に保っている。
   - フォルダ要素は `data: { list: {} }` または `data: { itemContainer: {} }` を持つ。
6. **W3C `color-scheme` × `iframe` 透過仕様**: 親ページと `iframe` 内の `:root` `color-scheme`（`light` / `dark`）が不一致だと、Chromium は透明ではなく不透明な `Canvas` 背景を描画する。`App.tsx` から `arcline:overlay-scheme` で `resolvedScheme` を送信し、`overlay.ts` 側で `iframe.style.colorScheme` を常に同期することで全画面ステージ展開時の透過を保証している。
7. **macOS Chromium `popover="auto"` × 右クリック競合**: macOS では `contextmenu` が `mousedown` 時に発火するため、直後の `mouseup` が `popover="auto"` を即座に light-dismiss してしまう。`ContextMenu.tsx` では `popover="manual"` + 次 tick 登録のメニュー外 `pointerdown` / `Escape` 監視を使い、Top Layer・CSS Anchor Positioning・アニメーションを保ちつつ安定動作させている。
8. **二本指横スワイプとブラウザ戻る／進むの非競合**: サイドバー側ルートに `overscroll-behavior-x: none`（ホストページは `auto` のまま無変更）＋ `window` への非パッシブ `wheel` リスナー（`preventDefault()`）＋ `SpaceSwipeMachine` の慣性（140ms）吸収により、Space 切替と Web ページの戻る／進むを完全分離している。
9. **プライベートデータの扱い**: OSS 公開予定のため、ユーザーの `StorableSidebar.json`・実データスクショ（`extension/test-results/`）・参考リポジトリ（`refs/`）は **絶対に git にコミットしない**（`.gitignore` で除外済み）。
   - 製品スクショ（`docs/screenshots/`）も GitHub には置かない。参考コピーは Mac Studio の `~/Code/Reference/Arcline/screenshots/`。撮影スクリプトはローカルの `docs/screenshots/` に書き出す。

---

## 5. 参考 OSS リポジトリ（`scripts/dev.sh setup-refs` で `refs/` に取得）

| リポジトリ | 主に参考にした設計 |
| --- | --- |
| `pierregoutheraud/volet` | OKLCH `@property --space-hue` 遷移、純粋 `deriveState`、SerialQueue 書き込み、Playwright `chrome.developerPrivate` 診断 |
| `lophas/arc-sidebar-chrome` | 実マウス左端ホバー検証パターン（rAF 0ペイント検査・graze 棄却・ドラッグ抑止・YouTube 10px / Reddit `:not(:defined)` 耐性・SPA 自己修復） |
| `winzipsdo/sidearc` | 繊細なタイポグラフィ・スクロールフェード・ホバー時の小さな閉じる丸ボタン |
| `nisargkolhe/arcify` | Bookmarks 永続化モデルと Arc 移行 UX |
| `Tanvir-rahman/spaces-plus` | Tab Groups を使った Space 分離と再起動復旧 |

---

## 6. 2026-11-29 時点の状態

スワイプ、アイコンピッカー、Command Bar のモード分離、ガイドページ、Native Messaging ブリッジは `main` に入っている。公開も済んでいる。

1. **サイドバーと Service Worker**（GitHub [#11](https://github.com/yama662607/Arcline/issues/11)）:
   - コンテキストメニューは `sidepanel/sidebar-menus.tsx`。新規タブの横取りは `background/command-bar-tabs.ts`。フレームトークンは `background/frame-tokens.ts`。ランタイムメッセージは `background/runtime-routes.ts`。
   - 許容した失敗は `debugWarn` / `debugFallback` を通す。デバッグログは `chrome.storage.local` の `arcline:debug` が true のときだけ出る。
2. **Command Bar モーダル**（GitHub [#8](https://github.com/yama662607/Arcline/issues/8)）:
   - 同じタブのあいだは iframe を使い回す。タブが隠れたときは破棄して RAM を返す。
   - Escape の優先順位（ヘルプ、クエリ、閉じる）は Command Bar が持つ。ホストページの Escape は iframe へ転送する。
3. **1.0.2 の公開**:
   - manifest は `1.0.2`。GitHub Release のタグも `1.0.2`。
   - 2026-11-29 に Chrome Web Store へ `release/arcline-1.0.2-cws.zip` を提出し、審査は通過した。
   - 審査に出した画像は overlay、command bar、settings、theme studio、tools の 5 枚。gradient と context menu は用意したが提出していない。
   - その後の `CHROMEWEBSTORE.md` は、hero を先頭にした別の 5 枚と 440×280 のプロモ枠を用意している。画像は git に無く、ダッシュボードへの再アップロードはまだである。
   - 2026-12-03 に GitHub Release **1.0.3** を切った。2026-12-07 に、フォルダプレビューの修正を入れた **1.0.4** を GitHub Release に出した。1.0.4 は 2026-12-08 に掲載文・画像とあわせてストアの審査へ送り、同日に公開された（1.0.3 は出さない）。タグ `1.0.2` と、その Release に付いた 2026-11-28 の zip はそのまま。続きは [HANDOFF_2026-12-01.md](HANDOFF_2026-12-01.md)。

---

## 7. 検証

件数やサイズはここに書かない。実行した結果を正とする。

- 入口は `scripts/verify.sh`。どの機能をどの層で確かめるか、手動のまま残る箇所は [verify スキル](../.agents/skills/verify/SKILL.md) にある。
- CLI: `scripts/verify.sh cli`。
