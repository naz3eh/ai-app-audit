import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Watcher } from './state.js';
import type { EventLog, WatchEvent } from './events.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function loadAsset(name: string): string {
  const candidates = [
    path.join(here, '..', 'web', name),
    path.join(here, 'web', name),
  ];
  for (const candidate of candidates) {
    try {
      return fs.readFileSync(candidate, 'utf8');
    } catch {
      continue;
    }
  }
  throw new Error(`web asset missing: ${name}`);
}

export interface WebDeps {
  watcher: Watcher;
  events: EventLog;
  intervalMs: number;
  resolveNames: boolean;
  home?: string;
  fdaStatus?: string;
}

export interface SnapshotEvent {
  type: 'snapshot';
  cards: unknown[];
  events: WatchEvent[];
  intervalMs: number;
  resolveNames: boolean;
  home?: string;
  fdaStatus?: string;
}

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function hostAllowed(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) {
    return false;
  }
  return hostHeader === `127.0.0.1:${port}` || hostHeader === `localhost:${port}`;
}

export function originAllowed(origin: string | undefined, port: number): boolean {
  if (!origin) {
    return true;
  }
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

export function securityHeaders(): Record<string, string> {
  return {
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
}

export function generateToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function createWebServer(deps: WebDeps, token: string, port: number): http.Server {
  const indexTemplate = loadAsset('index.html');
  const appJs = loadAsset('app.js');
  const styleCss = loadAsset('style.css');

  const renderIndex = () => indexTemplate.split('__TOKEN__').join(token);

  const writeSnapshot = (res: http.ServerResponse) => {
    const snapshot: SnapshotEvent = {
      type: 'snapshot',
      cards: deps.watcher.agentCards(),
      events: deps.events.all(),
      intervalMs: deps.intervalMs,
      resolveNames: deps.resolveNames,
      home: deps.home,
      fdaStatus: deps.fdaStatus,
    } as SnapshotEvent;
    res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);

    if (!hostAllowed(req.headers.host, port)) {
      res.writeHead(403, { 'Content-Type': 'text/plain', ...securityHeaders() });
      res.end('forbidden');
      return;
    }
    if (!originAllowed(req.headers.origin, port)) {
      res.writeHead(403, { 'Content-Type': 'text/plain', ...securityHeaders() });
      res.end('forbidden');
      return;
    }
    if (!tokenMatches(url.searchParams.get('t') ?? '', token)) {
      res.writeHead(403, { 'Content-Type': 'text/plain', ...securityHeaders() });
      res.end('forbidden');
      return;
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...securityHeaders() });
      res.end(renderIndex());
      return;
    }
    if (url.pathname === '/app.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', ...securityHeaders() });
      res.end(appJs);
      return;
    }
    if (url.pathname === '/style.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', ...securityHeaders() });
      res.end(styleCss);
      return;
    }
    if (url.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        Connection: 'keep-alive',
        ...securityHeaders(),
      });
      res.write('retry: 2000\n\n');
      writeSnapshot(res);
      const listener = (event: WatchEvent) => {
        res.write(`data: ${JSON.stringify({ type: 'event', event })}\n\n`);
      };
      deps.events.onEvent(listener);
      const ping = setInterval(() => {
        const snapshot = {
          type: 'snapshot',
          cards: deps.watcher.agentCards(),
          events: deps.events.all(),
          intervalMs: deps.intervalMs,
          resolveNames: deps.resolveNames,
          home: deps.home,
          fdaStatus: deps.fdaStatus,
        };
        res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
      }, 1100);
      req.on('close', () => {
        clearInterval(ping);
        deps.events.offEvent(listener);
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain', ...securityHeaders() });
    res.end('not found');
  });

  return server;
}

export async function startWebServer(
  deps: WebDeps,
  requestedPort: number,
): Promise<{ server: http.Server; port: number; token: string }> {
  const token = generateToken();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const port = requestedPort + attempt;
    const server = createWebServer(deps, token, port);
    const bound = await new Promise<boolean>((resolve) => {
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (bound) {
      return { server, port, token };
    }
  }
  throw new Error('no free port in the range 4170-4179');
}
