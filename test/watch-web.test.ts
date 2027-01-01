import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createWebServer, generateToken, hostAllowed, originAllowed, securityHeaders } from '../src/watch/web.js';
import { Watcher } from '../src/watch/state.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';

function makeServer(port: number) {
  const events = new EventLog();
  const watcher = new Watcher({
    home: '/Users/x',
    events,
    notifier: new Notifier(false),
    resolveNames: false,
    lookupAppInfo: () => null,
  });
  const token = generateToken();
  const server = createWebServer(
    { watcher, events, intervalMs: 1000, resolveNames: false },
    token,
    port,
  );
  return { server, token };
}

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve()));
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

function get(port: number, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, headers },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 65536) {
            req.destroy();
          }
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
        res.on('close', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

const PORT = 14170;

test('the web server serves the UI only with the right token', async () => {
  const { server, token } = makeServer(PORT);
  await listen(server, PORT);
  try {
    const ok = await get(PORT, `/?t=${token}`);
    assert.equal(ok.status, 200);
    assert.match(ok.body, /ai-app-audit/);

    const noToken = await get(PORT, '/');
    assert.equal(noToken.status, 403);

    const wrongToken = await get(PORT, '/?t=deadbeefdeadbeefdeadbeefdeadbeef');
    assert.equal(wrongToken.status, 403);

    const assets = await get(PORT, `/app.js?t=${token}`);
    assert.equal(assets.status, 200);
    const css = await get(PORT, `/style.css?t=${token}`);
    assert.equal(css.status, 200);
    const assetNoToken = await get(PORT, '/app.js');
    assert.equal(assetNoToken.status, 403);
  } finally {
    await close(server);
  }
});

test('the token is embedded in the served HTML for asset loading', async () => {
  const { server, token } = makeServer(PORT + 1);
  await listen(server, PORT + 1);
  try {
    const res = await get(PORT + 1, `/?t=${token}`);
    assert.ok(res.body.includes(`t=${token}`), 'asset URLs must carry the token');
    assert.ok(!res.body.includes('__TOKEN__'), 'no placeholder may survive');
  } finally {
    await close(server);
  }
});

test('security headers are present', async () => {
  const { server, token } = makeServer(PORT + 2);
  await listen(server, PORT + 2);
  try {
    const res = await get(PORT + 2, `/?t=${token}`);
    assert.equal(res.headers['content-security-policy'], "default-src 'self'; style-src 'self' 'unsafe-inline'");
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  } finally {
    await close(server);
  }
});

test('host header validation blocks DNS rebinding', async () => {
  const { server, token } = makeServer(PORT + 3);
  await listen(server, PORT + 3);
  try {
    const evil = await get(PORT + 3, `/?t=${token}`, { Host: 'evil.example.com' });
    assert.equal(evil.status, 403);
  } finally {
    await close(server);
  }
});

test('hostAllowed and originAllowed unit checks', () => {
  assert.ok(hostAllowed('127.0.0.1:4170', 4170));
  assert.ok(hostAllowed('localhost:4170', 4170));
  assert.ok(!hostAllowed('evil.com', 4170));
  assert.ok(!hostAllowed(undefined, 4170));
  assert.ok(!hostAllowed('127.0.0.1:4171', 4170));
  assert.ok(originAllowed(undefined, 4170));
  assert.ok(originAllowed('http://127.0.0.1:4170', 4170));
  assert.ok(!originAllowed('http://evil.com', 4170));
});

test('the SSE stream starts with a snapshot', async () => {
  const { server, token } = makeServer(PORT + 4);
  await listen(server, PORT + 4);
  try {
    const result = await new Promise<string>((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port: PORT + 4, path: `/events?t=${token}` },
        (res) => {
          let body = '';
          res.on('data', (chunk) => {
            body += chunk;
            if (body.includes('"type":"snapshot"')) {
              req.destroy();
              resolve(body);
            }
          });
          res.on('error', () => resolve(body));
        },
      );
      req.on('error', () => resolve(''));
      req.end();
      setTimeout(() => {
        req.destroy();
        reject(new Error('timed out waiting for the snapshot event'));
      }, 4000).unref();
    });
    assert.match(result, /"type":"snapshot"/);
  } finally {
    await close(server);
  }
});

test('unknown paths 404', async () => {
  const { server, token } = makeServer(PORT + 5);
  await listen(server, PORT + 5);
  try {
    const res = await get(PORT + 5, `/etc/passwd?t=${token}`);
    assert.equal(res.status, 404);
  } finally {
    await close(server);
  }
});

test('securityHeaders has no network dependencies', () => {
  const headers = securityHeaders();
  assert.ok((headers["Content-Security-Policy"] ?? "").includes("default-src 'self'"));
});
