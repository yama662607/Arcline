/**
 * Instructions a user pastes into an AI coding agent. CLI + Skill and the Raycast extension are
 * separate on purpose: many people want one without the other.
 */
export function cliSkillPrompt(lang: 'en' | 'ja', version: string): string {
  if (lang === 'ja') {
    return `https://github.com/yama662607/Arcline（llms.txt 参照）から Arcline ${version} の CLI と Agent Skill をセットアップしてください：
1. 私の環境（OS・Node/Bun/pnpm・AI エージェントのスキルフォルダ）を確認する。
2. \`npx skills add yama662607/Arcline\`（または \`gh skill install yama662607/Arcline\`、不可なら \`skills/arcline/\` をコピー）で Agent Skill を導入する。
3. \`packages/arcline-cli\` をセットアップして \`arcline\` コマンドを使えるようにし、\`arcline --help\` と \`arcline doctor --json\` で確認する。
4. ブックマークや個人データは一切変更せず、読み取り専用で \`arcline spaces --json\` の動作確認をして結果を報告する。`;
  }
  return `Set up the Arcline ${version} CLI and Agent Skill from https://github.com/yama662607/Arcline (see llms.txt):
1. Inspect my OS, Node/Bun/pnpm, and AI agent skill directories.
2. Install the Arcline Agent Skill via \`npx skills add yama662607/Arcline\` (or \`gh skill install yama662607/Arcline\`, falling back to copying \`skills/arcline/\`).
3. Set up \`packages/arcline-cli\` so \`arcline\` works in my shell, and verify with \`arcline --help\` and \`arcline doctor --json\`.
4. Run read-only verification (\`arcline spaces --json\`) without modifying any bookmarks or personal data, and summarize what was installed.`;
}

export function raycastPrompt(lang: 'en' | 'ja', version: string): string {
  if (lang === 'ja') {
    return `https://github.com/yama662607/Arcline の Arcline ${version} 用 Raycast 拡張を導入してください（手順は integrations/raycast/README.md 参照）：
1. Raycast がインストールされているか、Bun または npm が使えるかを確認する。
2. リポジトリを取得し（既にあれば再利用）、\`integrations/raycast\` で依存をインストール＆ビルドする（\`bun install && bun run build\`、Bun がなければ \`npm install && npm run build\`）。
3. 開いているタブ検索・Space 切替・現在タブの即ピン留めも使えるように、\`node packages/arcline-cli/bin/arcline.mjs bridge install --browser brave\`（Chrome 利用時は \`--browser chrome\`）でライブブリッジを登録する。
4. Raycast の「Import Extension」で \`integrations/raycast\` を選ぶ手順を、フォルダの絶対パス付きで私に案内する（この操作は私が行います）。
5. 続けて、Raycast 設定 → Extensions → Arcline で Browser（Brave / Chrome）と Profile Directory を選び、「Search Arcline Command Bar」や「Switch Arcline Space」にホットキーを割り当てる方法を案内する。
6. ブックマークや個人データは一切変更しない。`;
  }
  return `Install the Raycast extension for Arcline ${version} from https://github.com/yama662607/Arcline (see integrations/raycast/README.md):
1. Check that Raycast is installed and that Bun or npm is available.
2. Get the repository (reuse it if already cloned), then install and build in \`integrations/raycast\` (\`bun install && bun run build\`, or \`npm install && npm run build\` without Bun).
3. Run \`node packages/arcline-cli/bin/arcline.mjs bridge install --browser brave\` (or \`--browser chrome\`) so live Open Tabs, Switch Space, and Pin Current Tab work immediately.
4. Walk me through Raycast's "Import Extension" command and selecting \`integrations/raycast\`, giving me the folder's absolute path (I will do this step).
5. Then explain how to pick the Browser (Brave / Chrome) and Profile Directory under Raycast Settings → Extensions → Arcline, and assign hotkeys to "Search Arcline Command Bar" and "Switch Arcline Space".
6. Do not modify any bookmarks or personal data.`;
}

export function extensionVersion(): string {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return '';
  }
}
