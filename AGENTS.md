# AGENTS.md

## 開発と検証

- コマンドは `scripts/` に集約し、ローカルと CI で同じ入口を使う。初回は `scripts/dev.sh setup`、拡張のビルドは `scripts/build.sh`。
- 編集後は `scripts/verify.sh quick` を通す。整形と lint の自動修正は `scripts/dev.sh fix`。失敗の原因を直して再検証し、結果を報告する。
- UI・ショートカット・オーバーレイ・Command Bar・Background/Content Script の変更は `scripts/verify.sh ui [spec...]` でエラー0、再読み込み2回、対象 E2E を確認。未カバーの操作は追加する。ちらつきやフォーカスは実画面で計測する。
- 拡張ショートカット・内部ページ・アドレスバー・実フォーカスには `scripts/verify.sh keys` も使う。Mac の画面とキーボードを占有するので実行前に知らせる。
- 機能変更や検証漏れを機に、[verify スキル](.agents/skills/verify/SKILL.md) の対応表と `scripts/` の検査を見直す。再現条件をテストにし、手動確認の範囲を明記する。
- 配布手順は [docs/RELEASE.md](docs/RELEASE.md)。`main` へ push したら毎回 `ssh mbp 'cd ~/Code/Projects/Arcline && git pull --ff-only origin main && scripts/build.sh'` を実行する。

## プロジェクト制約

- 最新の作業状況と次にやることは [docs/HANDOFF_2026-12-13.md](docs/HANDOFF_2026-12-13.md)、詳細なアーキテクチャとハマりポイントは [docs/HANDOFF_STUDIO.md](docs/HANDOFF_STUDIO.md) を参照。
- アプリ名とコードに `v2` 表記を入れない。拡張のソース版は `extension/public/manifest.json` の **1.0.6**（2026-12-27 に GitHub Release 公開・Chrome Web Store 審査待ち、承認後自動公開）。Chrome Web Store の公開版は **1.0.5**（2026-12-25 に公開を確認）。CLI パッケージ（`packages/arcline-cli`）とポータブル書き出し形式は **1.0.0** のまま別管理する。
- `overlay.js` は MV3 `content_scripts` 制約のため `extension/vite.overlay.config.ts` で独立 IIFE ビルド（ES import ゼロ）を維持する。
- 個人データ（`StorableSidebar.json`・実データスクショ・`refs/`）は絶対にコミットしない。
