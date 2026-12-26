# Playwright E2E テスト

テストは `extension/tests/e2e/` にある。最初に `scripts/dev.sh setup` を実行する。標準では Mac に入っている Brave を使い、未導入の場合は Playwright の Chromium を使う。

```bash
scripts/verify.sh ui
scripts/verify.sh e2e sidebar-workflows --workers=1 --retries=0
scripts/verify.sh e2e --no-build --list
```

`ui` は拡張をビルドして読み込み診断と E2E を行う。`e2e` も毎回ビルドする。テストだけの編集で同じ作業ツリーのビルドを再利用するときは `--no-build` を先頭に付ける。

各テストは `fixtures.ts` が用意する一時プロファイルとローカルサーバーを使う。テスト用ブラウザの選び方、再現条件の記録、実キーと手動確認の範囲は [verify スキル](../../.agents/skills/verify/SKILL.md) を参照する。CI と同じ環境は [開発手順](../development-setup.md) に沿って準備する。
