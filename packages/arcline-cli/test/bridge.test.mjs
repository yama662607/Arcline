import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { callBridge, writeBridgeLauncher } from '../src/bridge.mjs';
import { main } from '../src/cli.mjs';

const bridgeBin = fileURLToPath(new URL('../bin/arcline-bridge.mjs', import.meta.url));

function writeNativeMsg(stream, obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  stream.write(Buffer.concat([header, payload]));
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

  // Wait for socket to appear
  for (let i = 0; i < 40 && !fs.existsSync(socketPath); i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(fs.existsSync(socketPath), true);

  try {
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
    child.stdin.end();
    child.kill();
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
    env: { PATH: '/usr/bin:/bin', HOME: os.homedir(), ARCLINE_BRIDGE_SOCKET: socketPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  for (let i = 0; i < 40 && !fs.existsSync(socketPath); i += 1) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(fs.existsSync(socketPath), true);
  child.stdin.end();
  child.kill();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function withFakeBridge(onRequest, fn) {
  const net = await import('node:net');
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
