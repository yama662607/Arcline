<div align="center">

# Arcline（アークライン）

**Chrome と Brave 向けのサイドバーとコマンドバーです。Space、ピン、履歴を検索できます。Raycast からも開けます。**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4f46e5?style=flat-square)](extension/public/manifest.json)
[![Languages: EN / JA](https://img.shields.io/badge/i18n-English%20%7C%20日本語-10b981?style=flat-square)](README.md)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-blue?style=flat-square)](LICENSE)

[**Chrome ウェブストア**](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp) · [**English**](README.md) · [**日本語**](README.ja.md) · [**Raycast 拡張**](integrations/raycast/README.md#japanese) · [**CLI**](packages/arcline-cli/README.md) · [**llms.txt**](llms.txt) · [**プライバシー**](PRIVACY.md)

</div>

---

## Arc から移る方へ

Arc は 2026 年 12 月 22 日に使えなくなります。Arcline を使うと、Arc のサイドバーを Chrome や Brave に持ってこられます。

1. Arc が開けるうちに、サイドバーのファイルを別の場所へコピーしておきます。
   - macOS: `~/Library/Application Support/Arc/StorableSidebar.json`
   - Windows: `%LOCALAPPDATA%\Packages\TheBrowserCompany.Arc_ttt1ap7aakyb4\LocalCache\Local\Arc\StorableSidebar.json`
2. [Chrome ウェブストア](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp)から Arcline を入れます。
3. 最初の画面で「Arc から持ってくる」を選び、そのファイルを選びます（あとから「設定 → Arc」でもできます）。Space、色、粒子、アイコン、ピン、ネストしたフォルダ、Top Apps が「その他のブックマーク / Arcline」に入ります。今あるブックマークはそのままです。

うまく移らなかったものや、Arc にあって困っている機能があれば、[Discussions](https://github.com/yama662607/Arcline/discussions) か[フィードバックフォーム](https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform)で教えてください。

Arcline は個人のプロジェクトで、The Browser Company とは関係ありません。

---

## 概要

Arc に近いサイドバーを、Chrome と Brave の拡張機能として動かします。データはこのブラウザの中に残ります。

- **サイドバー（`⌃G`）**: 普段は幅を取りません。左端でカーソルを止めると出てきます。別モニタからの通過では開かず、ページを拡大しても大きさが変わりません。`⌃G` を押すと、どのページでも横に出したままにできます。ページはその分だけ右に寄ります。`brave://` や `chrome://` ではサイドパネルで開き、通常のページに戻ると閉じます。
- **コマンドバー（`⌘T`）**: 新しいタブが検索欄になります。開いているタブ、お気に入り、Space のピン、履歴、アーカイブ、サイト内検索（`g`、`gh`、`yt`、`wiki`、`gpt`、`pplx` + `Tab`）をまとめて引けます。
- **Space とテーマ**: お気に入りと Space のフォルダは「その他のブックマーク / Arcline」に保存します。サイドバーの上で 2 本指の横スワイプをすると Space が変わり、ページの戻る・進むには使いません。テーマは OKLCH のグラデーション（1〜3 色）と、任意のフィルム粒子です。
- **Arc から読み込む**: `StorableSidebar.json` から Space、色、粒子、アイコン、ピン、ネストしたフォルダ、Top Apps を読み込みます。
- **CLI と Agent Skill**: 同梱の `arcline` コマンドは、Space の参照、履歴検索、JSON 書き出し、Arc のサイドバーファイルの変換ができます。詳しくは [packages/arcline-cli](packages/arcline-cli/README.md) を参照してください。

---

## ホットキー

Chromium の仕様上、拡張機能の既定グローバルショートカットは数字キーに制限されています。Raycast 拡張を使うか、`chrome://extensions/shortcuts`（Brave は `brave://extensions/shortcuts`）で **「Arcline のコマンドバーを開く」** のスコープを **グローバル** にしてキーを割り当ててください。

[Raycast 拡張](integrations/raycast/README.md#japanese) を使うと、`⌥ Space` や `⌘ ⇧ K` などの好きなキーを割り当てられます。

- **Search Arcline Command Bar**: Raycast から、開いているタブ、お気に入り、Space のピン、履歴、サイト内検索を引けます。
- **Arcline Favorites**: お気に入りを一覧し、Raycast Quicklink に個別のホットキーを割り当てられます。
- **Open Arcline New Tab**: Brave / Chrome を前面に出し、コマンドバーの新しいタブを開きます。
- **Browse Arcline Spaces**、**Switch Arcline Space**、**Pin Current Tab**、**Add Pin to Arcline Space**。

---

## インストール

**拡張機能**: [Chrome ウェブストア](https://chromewebstore.google.com/detail/arcline/jplgpgpmmnenggkbjjiokhpnpajlcgdp)から入れてください（Chrome と Brave）。以下は追加のツールの手順です。

```bash
# 1. Agent Skill（どちらか一方）
npx skills add yama662607/Arcline
gh skill install yama662607/Arcline

# 2. Arcline CLI（@arcline/cli、Node.js 22+、依存なし）
git clone https://github.com/yama662607/Arcline.git && cd Arcline
bun link --cwd packages/arcline-cli   # または: npm link ./packages/arcline-cli
arcline --help && arcline spaces --json

# 3. Raycast 拡張（macOS / Windows）
cd integrations/raycast && npm install && npm run build
# 完了後、Raycast -> Import Extension から integrations/raycast を選択
```

エージェント導入用プロンプト: [docs/agent-install.md](docs/agent-install.md)

---

## CLI（`arcline`）と Agent Skill

次のコマンドは `--json` で JSON を出します。詳細は [packages/arcline-cli](packages/arcline-cli/README.md)、[skills/arcline/SKILL.md](skills/arcline/SKILL.md)、[llms.txt](llms.txt) にあります。

```bash
arcline doctor --json
arcline spaces --json
arcline search "論文" --history --json
arcline export --out arcline-context.json --json
arcline import-arc --file ~/Library/Application\ Support/Arc/StorableSidebar.json --json
```

*（グローバルリンクしない場合は、`arcline` を `node packages/arcline-cli/bin/arcline.mjs` に置き換えてください。）*

---

## Brave の設定

1. `brave://settings/appearance` の **タブ** で以下を設定します。
   - **垂直タブを使用**: ON
   - **最小化時に完全に隠す**: ON
   - **右側に表示**: ON（Brave 自身のタブを右に置き、左端を Arcline に空けます）
2. 垂直タブを折りたたみボタンで最小化します。
3. **サイドパネルの位置** を **左** にすると、`brave://` ページでも左側に揃います。

> **タブグループ削除の確認について:** この確認は、開いているタブグループの話です。Arcline の Space とピンはブックマークに保存しているので残ります。**「今後表示しない（Don't ask again）」** にチェックを入れて閉じて構いません（または外観設定で「タブグループを自動的に保存する」を OFF にできます）。

---

## 開発

必要な環境: Node.js 22+、`pnpm` 9+、`just`（任意）。

```bash
pnpm install
just check            # format / lint / 型チェック / テスト
just build            # MV3 ビルド -> extension/dist/
just check-extension  # 実機ブラウザ診断 + reload 確認
just e2e              # Playwright E2E テスト（Brave / Chromium）
just package          # Chrome Web Store 用 ZIP (release/arcline-<manifest.version>-cws.zip) を生成
node --test packages/arcline-cli/test/cli.test.mjs
```

## プライバシー

Arcline は外部通信を行いません。詳細は [PRIVACY.md](PRIVACY.md) と [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md) にあります。

## フィードバック・バグ報告

- **フィードバックフォーム（ログイン不要）**: [Google フォームから送る](https://docs.google.com/forms/d/e/1FAIpQLSdXf5b7sSiMUez01iu137XaH0u2D9kvgQLBIUUF4D4MRR7yIg/viewform)
- **バグ報告・機能リクエスト**: [GitHub Issues を開く](https://github.com/yama662607/Arcline/issues/new/choose)
- **質問・アイデア・Arc からの移行の報告**: [GitHub Discussions](https://github.com/yama662607/Arcline/discussions)
- **手伝ってくださる方へ**: Windows や他の Chromium ブラウザでの動作確認、翻訳は、コードに詳しくなくてもできます。[help wanted](https://github.com/yama662607/Arcline/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22help%20wanted%22) と [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。

## ライセンス

GPL-3.0 — [LICENSE](LICENSE) を参照してください。
