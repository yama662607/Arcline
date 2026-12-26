import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { READ_ONLY_BRIDGE_METHODS } from '../src/bridge.mjs';
import { LIVE_COMMANDS } from '../src/live-commands.mjs';

function names(file, pattern) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

test('the native host implements exactly the methods used by the CLI and Raycast', () => {
  const host = names(
    '../../../extension/src/background/native-bridge.ts',
    /^\s*case ['"]([^'"]+)['"]:/gm,
  );
  const direct = /\bcallBridge\(\s*['"]([^'"]+)['"]/g;
  const cli = new Set([
    ...names('../src/bridge.mjs', direct),
    ...names('../src/cli.mjs', direct),
    ...Object.values(LIVE_COMMANDS).flatMap((group) =>
      Object.values(group).map((cmd) => cmd.method),
    ),
  ]);
  const raycast = new Set(
    names(
      '../../../integrations/raycast/src/lib/bridge.ts',
      /\bcallArclineBridge(?:<[^>]+>)?\(\s*['"]([^'"]+)['"]/g,
    ),
  );
  assert.equal(host.length, 28);
  assert.equal(cli.size, 24);
  assert.deepEqual(
    raycast,
    new Set([
      'tabs.list',
      'tabs.focus',
      'space.switch',
      'tabs.pinActive',
      'pin.add',
      'pin.delete',
      'favorite.add',
      'favorite.delete',
    ]),
  );
  assert.deepEqual(host.sort(), [...new Set([...cli, ...raycast])].sort());
  assert.deepEqual([...raycast].filter((method) => !cli.has(method)).sort(), [
    'space.switch',
    'tabs.focus',
    'tabs.list',
    'tabs.pinActive',
  ]);
  assert.deepEqual(
    READ_ONLY_BRIDGE_METHODS,
    new Set([
      'ping',
      'spaces.list',
      'space.tree',
      'bookmarks.tree',
      'siteSearch.list',
      'tabs.list',
    ]),
  );
  for (const name of READ_ONLY_BRIDGE_METHODS) assert.ok(host.includes(name), name);
});
