# Arcline の開発環境

Node.js 22 以上、ルートの `package.json` が指定する pnpm、Raycast の型検査用の Bun、Bash を用意する。プロジェクト直下で次を実行する。

```bash
scripts/dev.sh setup
scripts/verify.sh quick
scripts/build.sh
```

依存がキャッシュ済みなら `scripts/dev.sh setup --offline` も使える。Brave の `brave://extensions/` でデベロッパーモードを有効にし、パッケージ化されていない拡張機能として `extension/dist/` を選択する。

## 変更と検証

- ページの監視ビルドは `scripts/dev.sh watch`。Service Worker とオーバーレイは独立ビルドなので、拡張全体を確認するときは監視を止めて `scripts/build.sh` を実行する。拡張と既に開いている検証ページの両方を再読み込みする。
- 自動整形と lint 修正には `scripts/dev.sh fix` を使い、差分を見て `scripts/verify.sh quick` で再確認する。
- 画面変更には `scripts/verify.sh ui sidebar-workflows` のように対象を渡す。引数を省くと全 E2E が走る。実キーは Mac を占有するため、実行前に知らせる。
- [CI](../.github/workflows/ci.yml) と同じ Chromium で実行するには初回に `pnpm --dir extension exec playwright install chromium` で準備し、`ARCLINE_BROWSER=chromium scripts/verify.sh ui` を使う。
- `scripts/dev.sh debug-browser` で一時プロファイルの Brave を起動できる。既定の CDP ポートは 9222。接続先は `http://127.0.0.1:9222/json/list` で確認する。
- 検証の詳細は [verify スキル](../.agents/skills/verify/SKILL.md) を参照し、新しい問題の再現手順と検査結果を反映する。

## 握りつぶしているエラーを表示する（デバッグログ）

背景スクリプトは、タブが途中で閉じられた場合などの「起きても問題ない失敗」を `debugWarn(label)` で黙って処理しています。不具合を調べるときは、Service Worker の DevTools コンソールで次を実行すると、ラベル付きで `console.warn` に出力されます。

```js
chrome.storage.local.set({ 'arcline:debug': true });   // 有効化
chrome.storage.local.remove('arcline:debug');          // 無効化
```
