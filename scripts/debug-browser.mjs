import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { extensionArgs, MAC_BRAVE_PATH } from '../extension/scripts/browser.mjs';

const port = Number(process.argv[2] ?? 9222);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Expected a port from 1 to 65535');
const profile = mkdtempSync(join(tmpdir(), 'arcline-cdp-debug-'));
try {
  console.log(`Brave CDP targets: http://127.0.0.1:${port}/json/list`);
  const child = spawnSync(
    MAC_BRAVE_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      ...extensionArgs(resolve('extension/dist'), { brave: true }),
      'https://example.com',
    ],
    { stdio: 'inherit' },
  );
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
} finally {
  rmSync(profile, { recursive: true, force: true });
}
