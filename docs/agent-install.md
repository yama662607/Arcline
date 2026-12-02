# Agent Install Prompt

Paste this prompt into Claude Code, Codex, Cursor, Antigravity, or Gemini CLI to install the Arcline CLI (`@arcline/cli`), Agent Skill (`skills/arcline`), and Raycast extension (`integrations/raycast`).

## English

```text
Install the Arcline CLI (package 1.0.0), Agent Skill, and Raycast extension from https://github.com/yama662607/Arcline on my machine. The extension manifest in this repo is 1.0.3:

1. Check my local environment first: OS, Node.js (22+), Bun/pnpm/npm availability, whether Raycast is installed, and which local agent skill directories exist.
2. Install the Arcline Agent Skill with `npx skills add yama662607/Arcline` or `gh skill install yama662607/Arcline` (if neither works, clone the repo and copy `skills/arcline/` into my skill directory).
3. Install or link `packages/arcline-cli` (preferring `bun` or my existing package manager) and verify `arcline --help` and `arcline spaces --json`.
4. If I am on macOS and Raycast is installed, build `integrations/raycast` (`npm install && npm run build`) and tell me if I need to run Raycast's Import Extension step.
5. Do not change browser bookmarks or other personal data. Run `arcline doctor --json` and `arcline spaces --json` and report the result.
```

## 日本語

```text
https://github.com/yama662607/Arcline の Arcline CLI（パッケージ 1.0.0）、Agent Skill、Raycast 拡張をこの環境に導入してください（拡張の manifest は 1.0.3）。

1. まずローカル環境を確認してください（OS、Node.js 22+ / Bun / pnpm / npm の有無、Raycast の有無、エージェントのスキル配置先）。
2. `npx skills add yama662607/Arcline` または `gh skill install yama662607/Arcline` で Agent Skill を導入してください。どちらも使えない場合はリポジトリをクローンし、`skills/arcline/` をスキル配置先へコピーしてください。
3. `packages/arcline-cli` を導入・リンクし、`arcline --help` と `arcline spaces --json` の動作を確認してください。
4. macOS で Raycast が入っている場合は `integrations/raycast` で `npm install && npm run build` を実行し、Raycast の Import Extension 手順が必要なら案内してください。
5. ブラウザのブックマークや個人データは変更しないでください。`arcline doctor --json` と `arcline spaces --json` を実行し、結果を報告してください。
```
