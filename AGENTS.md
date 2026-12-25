# AGENTS.md

## 必須ワークフロー

- **編集後の品質ゲート**: 必ず `just check`（エラー時は `just fix` → `just check`）を実行し、結果を報告する。
- **UI・ショートカット・オーバーレイ・Command Bar・Background/Content Script 変更時の実機検証**:
  - `just check-extension`（実機 Brave/Chromium で 0 エラー＆reload 確認）
  - `just e2e [spec]`（Playwright 実機 E2E で対象シナリオを検証。未カバーなら追加する）
  - 拡張のショートカット・`brave://` ページ・アドレスバー・実フォーカスが絡む変更は `scripts/verify.sh keys`（実 OS キー入力。Playwright ではショートカットが発火しない）
  - どの機能をどの層で確かめるか、手動のまま残る箇所は `verify` スキル（`.agents/skills/verify/SKILL.md`）にまとめる。機能や検証を足したら表も更新する。
  - ちらつき・フォーカス・ポップアップ挙動など体感バグは `just debug-browser`（CDP port 9222）や Playwright DOM/スクショ計測で実画面を確認してから完了報告する。
- **プッシュ後の `mbp` 反映**: `main` へプッシュしたら、毎回 `mbp` に SSH して `git pull --ff-only origin main && just build` で最新ビルドを反映する。

## 主要コマンド

- `just check` / `just fix` — format・lint・typecheck・unit test
- `just test [args]` / `just build` — Vitest / MV3 本番ビルド
- `just check-extension` / `just e2e [args]` / `just debug-browser` — 実機検証
- `scripts/verify.sh [quick|e2e|browser|keys|all]` — 検証の入口（keys は macOS + Brave で実キー入力、`--only` / `--list`）
- `just cws-prepare` / `just cws check|fill|submit` — Chrome Web Store の掲載情報をダッシュボードに入力・提出（手順は docs/RELEASE.md）

## プロジェクト制約

- 最新の作業状況と次にやることは [docs/HANDOFF_2026-12-13.md](docs/HANDOFF_2026-12-13.md)、詳細なアーキテクチャとハマりポイントは [docs/HANDOFF_STUDIO.md](docs/HANDOFF_STUDIO.md) を参照。
- アプリ名とコードに `v2` 表記を入れない。拡張の版は `extension/public/manifest.json` の **1.0.5**（2026-12-23 にストアへ提出し、審査を通過）。CLI パッケージ（`packages/arcline-cli`）とポータブル書き出し形式は **1.0.0** のまま別管理する。Chrome Web Store の公開版も **1.0.5**（2026-12-25 に公開を確認）。
- `overlay.js` は MV3 `content_scripts` 制約のため `extension/vite.overlay.config.ts` で独立 IIFE ビルド（ES import ゼロ）を維持する。
- 個人データ（`StorableSidebar.json`・実データスクショ・`refs/`）は絶対にコミットしない。
