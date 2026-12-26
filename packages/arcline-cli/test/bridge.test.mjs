import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { callBridge, writeBridgeLauncher } from '../src/bridge.mjs';
import { main, parseCli } from '../src/cli.mjs';
import { LIVE_COMMANDS, liveRequest } from '../src/live-commands.mjs';

const bridgeBin = fileURLToPath(new URL('../bin/arcline-bridge.mjs', import.meta.url));

function writeNativeMsg(stream, obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  stream.write(Buffer.concat([header, payload]));
}

// A socket path can already exist between bind and listen. A successful empty connection
// proves readiness without sending (or retrying) the actual operation under test.
async function waitForBridge(child, socketPath) {
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  let startupError;
  child.once('error', (error) => {
    startupError = error;
  });
  const deadline = Date.now() + 5000;
  let lastError;
  do {
    if (startupError) throw startupError;
    if (child.exitCode !== null || child.signalCode !== null) {
      assert.fail(
        `Bridge exited before listening (${child.exitCode ?? child.signalCode}): ${stderr}`,
      );
    }
    lastError = await new Promise((resolve) => {
      const probe = net.createConnection(socketPath);
      probe.once('error', resolve);
      probe.once('connect', () => {
        probe.end();
        resolve(null);
      });
    });
    if (!lastError) {
      assert.equal(fs.existsSync(socketPath), true);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.fail(`Bridge did not accept a connection: ${lastError.message} ${stderr}`);
}

async function stopBridge(child) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const closed = new Promise((resolve) => child.once('close', resolve));
  child.stdin.end();
  child.kill();
  await closed;
}

test('arcline-bridge relays JSON-RPC over Unix socket and 4-byte Native Messaging framing', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcline-bridge-test-'));
  const socketPath = path.join(tmpDir, 'bridge.sock');
  const prevEnv = process.env.ARCLINE_BRIDGE_SOCKET;
  process.env.ARCLINE_BRIDGE_SOCKET = socketPath;

  const child = spawn(process.execPath, [bridgeBin], {
    env: { ...process.env, ARCLINE_BRIDGE_SOCKET: socketPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  // Mock Chrome extension side: echo back received method + params
  let outBuf = Buffer.alloc(0);
  child.stdout.on('data', (chunk) => {
    outBuf = Buffer.concat([outBuf, chunk]);
    while (outBuf.length >= 4) {
      const len = outBuf.readUInt32LE(0);
      if (outBuf.length < 4 + len) break;
      const req = JSON.parse(outBuf.subarray(4, 4 + len).toString('utf8'));
      outBuf = outBuf.subarray(4 + len);
      writeNativeMsg(child.stdin, {
        id: req.id,
        ok: true,
        data: { echoedMethod: req.method, params: req.params },
      });
    }
  });

  try {
    await waitForBridge(child, socketPath);
    const res = await callBridge('siteSearch.setEnabled', { id: 'reddit', enabled: false });
    assert.deepEqual(res, {
      echoedMethod: 'siteSearch.setEnabled',
      params: { id: 'reddit', enabled: false },
    });

    // Verify CLI command end-to-end against live bridge
    let stdout = '';
    let stderr = '';
    const code = await main(
      ['site-search', 'edit', '--prefix', 'docs', '--label', 'Internal Docs', '--json'],
      {
        stdout: {
          write: (s) => {
            stdout += s;
          },
        },
        stderr: {
          write: (s) => {
            stderr += s;
          },
        },
      },
    );
    assert.equal(code, 0, stderr);
    const envelope = JSON.parse(stdout);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.data.echoedMethod, 'siteSearch.edit');
    assert.equal(envelope.data.params.prefix, 'docs');
    assert.equal(envelope.data.params.label, 'Internal Docs');
  } finally {
    await stopBridge(child);
    if (prevEnv === undefined) delete process.env.ARCLINE_BRIDGE_SOCKET;
    else process.env.ARCLINE_BRIDGE_SOCKET = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('generated bridge launcher boots under minimal launchd PATH (/usr/bin:/bin)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcline-launcher-test-'));
  const socketPath = path.join(tmpDir, 'bridge.sock');
  const launcherPath = writeBridgeLauncher({
    launcherPath: path.join(tmpDir, 'arcline-bridge-host.sh'),
    hostScriptPath: bridgeBin,
    nodeExecPath: process.execPath,
  });

  const child = spawn(launcherPath, [], {
    env: { PATH: '/usr/bin:/bin', HOME: tmpDir, ARCLINE_BRIDGE_SOCKET: socketPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  try {
    await waitForBridge(child, socketPath);
  } finally {
    await stopBridge(child);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

async function withFakeBridge(onRequest, fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcline-fake-bridge-'));
  const socketPath = path.join(tmpDir, 'bridge.sock');
  const prevEnv = process.env.ARCLINE_BRIDGE_SOCKET;
  process.env.ARCLINE_BRIDGE_SOCKET = socketPath;
  const received = [];
  const server = net.createServer((socket) => {
    let buf = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buf += chunk;
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      const req = JSON.parse(buf.slice(0, nl));
      received.push(req.method);
      onRequest(req, socket);
    });
  });
  await new Promise((resolve) => server.listen(socketPath, resolve));
  try {
    await fn(received);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevEnv === undefined) delete process.env.ARCLINE_BRIDGE_SOCKET;
    else process.env.ARCLINE_BRIDGE_SOCKET = prevEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('write methods are never re-sent after the bridge drops a request mid-flight', async () => {
  // Simulates the extension applying the write and the port closing before the response arrives.
  await withFakeBridge(
    (_req, socket) => socket.end(),
    async (received) => {
      await assert.rejects(
        callBridge('pin.add', { space: 'Main', url: 'https://example.com' }),
        (err) => {
          assert.equal(err.code, 'BRIDGE_CLOSED');
          assert.match(err.message, /may or may not have been applied/);
          return true;
        },
      );
      assert.deepEqual(received, ['pin.add']);
    },
  );
});

test('read-only methods are retried after a transient bridge drop', async () => {
  let calls = 0;
  await withFakeBridge(
    (req, socket) => {
      calls += 1;
      if (calls < 3) {
        socket.end();
        return;
      }
      socket.end(`${JSON.stringify({ id: req.id, ok: true, data: [{ id: 's1' }] })}\n`);
    },
    async (received) => {
      const res = await callBridge('spaces.list');
      assert.deepEqual(res, [{ id: 's1' }]);
      assert.deepEqual(received, ['spaces.list', 'spaces.list', 'spaces.list']);
    },
  );
});

test('a successful void response resolves to null without re-sending', async () => {
  await withFakeBridge(
    (req, socket) => socket.end(`${JSON.stringify({ id: req.id, ok: true })}\n`),
    async (received) => {
      assert.equal(await callBridge('pin.delete', { id: '42' }), null);
      assert.deepEqual(received, ['pin.delete']);
    },
  );
});

test('each live subcommand builds one request with the options it was given', () => {
  const request = (line) => {
    const { command, options, args } = parseCli(line.split(' '));
    const { method, params } = liveRequest(command, args[0], options);
    // What crosses the socket: keys without a value are gone.
    return [method, JSON.parse(JSON.stringify(params ?? {}))];
  };
  const cases = {
    'bookmarks delete --id 1 --recursive': [
      'bookmarks.delete',
      { id: '1', recursive: true, dryRun: false },
    ],
    'bookmarks move --id 1 --space W --index 2': [
      'bookmarks.move',
      { id: '1', space: 'W', index: 2 },
    ],
    'space create --name N --hue 0': ['space.create', { name: 'N', hue: 0 }],
    'space rename --space W --name N': ['space.rename', { space: 'W', name: 'N' }],
    'space theme --space W --icon star': ['space.theme', { space: 'W', icon: 'star' }],
    'space delete --space W --dry-run': ['space.delete', { space: 'W', dryRun: true }],
    'pin add --space W --url u --folder a/b': ['pin.add', { space: 'W', url: 'u', folder: 'a/b' }],
    'pin rename --id 1 --title T': ['pin.rename', { id: '1', title: 'T' }],
    'pin move --id 1 --space W --folder f': ['pin.move', { id: '1', space: 'W', folder: 'f' }],
    'pin delete --id 1': ['pin.delete', { id: '1', recursive: false, dryRun: false }],
    'folder create --space W --title T --parent p': [
      'folder.create',
      { space: 'W', title: 'T', parent: 'p' },
    ],
    'folder rename --id 1 --title T': ['folder.rename', { id: '1', title: 'T' }],
    'folder delete --id 1 --dry-run': [
      'folder.delete',
      { id: '1', recursive: false, dryRun: true },
    ],
    'favorite add --url u --title T': ['favorite.add', { url: 'u', title: 'T' }],
    'favorite delete --url u': ['favorite.delete', { url: 'u' }],
    'site-search list': ['siteSearch.list', {}],
    'site-search add --prefix p --label L --url u': [
      'siteSearch.add',
      { prefix: 'p', label: 'L', urlTemplate: 'u' },
    ],
    'site-search edit --prefix p --new-prefix q': [
      'siteSearch.edit',
      { prefix: 'p', newPrefix: 'q' },
    ],
    'site-search delete --id 1': ['siteSearch.delete', { id: '1' }],
    'site-search enable --prefix p': ['siteSearch.setEnabled', { id: 'p', enabled: true }],
    'site-search disable --id 1': ['siteSearch.setEnabled', { id: '1', enabled: false }],
  };
  for (const [line, expected] of Object.entries(cases)) assert.deepEqual(request(line), expected);
  const covered = Object.keys(cases).map((line) => line.split(' ').slice(0, 2).join(' '));
  const all = Object.entries(LIVE_COMMANDS).flatMap(([command, subcommands]) =>
    Object.keys(subcommands).map((sub) => `${command} ${sub}`),
  );
  assert.deepEqual(covered.sort(), all.sort());
  assert.throws(() => request('pin move --id 1'), {
    code: 'INVALID_ARGUMENT',
    message: 'pin move requires --id and --space.',
  });
  assert.throws(() => request('pin zap'), {
    message: 'Unknown pin subcommand: zap. Use add, rename, move, or delete.',
  });
});
