import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { collectTcc } from '../tcc.js';
import { plutilToJson, asObject, asString } from '../plist.js';
import type { TccRow } from '../types.js';
import { EventLog, type WatchEvent } from './events.js';
import { Notifier } from './notify.js';
import { Watcher, type AgentCard } from './state.js';
import { WatchLoop } from './loop.js';
import { LiveSnapshotSource, type SnapshotSource } from './runner.js';
import { ReplaySnapshotSource } from './replay.js';
import { Tui } from './tui.js';
import { startWebServer } from './web.js';

export interface WatchOptions {
  ui: boolean;
  port: number;
  intervalMs: number;
  openBrowser: boolean;
  notify: boolean;
  resolveNames: boolean;
  json: boolean;
  replayDir?: string;
  home?: string;
}

export function parseWatchArgs(args: string[]): { opts: WatchOptions; error?: string } {
  const opts: WatchOptions = {
    ui: false,
    port: 4170,
    intervalMs: 1000,
    openBrowser: true,
    notify: true,
    resolveNames: true,
    json: false,
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case '--ui':
        opts.ui = true;
        break;
      case '--no-open':
        opts.openBrowser = false;
        break;
      case '--no-notify':
        opts.notify = false;
        break;
      case '--no-resolve':
        opts.resolveNames = false;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--port': {
        const value = Number(args[i + 1]);
        if (!Number.isInteger(value) || value < 1 || value > 65535) {
          return { opts, error: '--port needs a number between 1 and 65535' };
        }
        opts.port = value;
        i += 1;
        break;
      }
      case '--interval': {
        const value = Number(args[i + 1]);
        if (!Number.isInteger(value) || value < 500) {
          return { opts, error: '--interval needs milliseconds, 500 or more' };
        }
        opts.intervalMs = value;
        i += 1;
        break;
      }
      case '--replay': {
        const dir = args[i + 1];
        if (!dir) {
          return { opts, error: '--replay needs a directory' };
        }
        opts.replayDir = dir;
        i += 1;
        break;
      }
      default:
        return { opts, error: `unknown flag for watch: ${arg}` };
    }
  }
  return { opts };
}

function lookupAppInfoLive(appPath: string): Promise<{ bundleId: string | null; name: string } | null> {
  return plutilToJson(`${appPath}/Contents/Info.plist`).then((plist) => {
    const obj = asObject(plist);
    if (!obj) {
      return null;
    }
    const bundleId = asString(obj.CFBundleIdentifier) ?? null;
    const name =
      asString(obj.CFBundleDisplayName) ?? asString(obj.CFBundleName) ?? asString(obj.CFBundleExecutable) ?? '';
    return { bundleId, name };
  });
}

function buildServiceLookup(rows: TccRow[]): (bundleId: string) => string[] {
  return (bundleId: string) => {
    const services = new Set<string>();
    for (const row of rows) {
      if (row.client === bundleId || row.client.startsWith(`${bundleId}.`)) {
        if (row.state === 'granted' || row.state === 'limited') {
          services.add(row.service);
        }
      }
    }
    return [...services];
  };
}

function copyToClipboardLive(text: string): void {
  const child = spawn('/usr/bin/pbcopy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
  child.on('error', () => undefined);
  child.stdin.write(text);
  child.stdin.end();
}

export function serviceLabels(): Record<string, string> {
  return {
    kTCCServiceScreenCapture: 'screen recording',
    kTCCServiceListenDevice: 'microphone',
    kTCCServiceMicrophone: 'microphone',
    kTCCServiceCamera: 'camera',
    kTCCServiceAccessibility: 'accessibility',
    kTCCServicePostEvent: 'input monitoring',
    kTCCServiceSystemPolicyAllFiles: 'full disk access',
  };
}

export function friendlyServices(services: string[]): string[] {
  const labels = serviceLabels();
  return services.map((service) => labels[service] ?? service.replace(/^kTCCService/, '').toLowerCase());
}

export interface WatchRun {
  close: () => void;
  watcher: Watcher;
  events: EventLog;
  webUrl?: string;
}

export async function runWatch(opts: WatchOptions): Promise<WatchRun> {
  const home = opts.home ?? os.homedir();
  const events = new EventLog();
  const notifier = new Notifier(opts.notify && !opts.replayDir);

  let tccRows: TccRow[] = [];
  if (!opts.replayDir) {
    try {
      const tcc = await collectTcc({});
      tccRows = tcc.rows;
    } catch {
      tccRows = [];
    }
  }
  const lookupServices = (bundleId: string) => friendlyServices(buildServiceLookup(tccRows)(bundleId));

  // Info.plist reads are async (plutil), so they resolve in the background:
  // the first tick shows the bundle-name fallback and the next tick picks up
  // the real display name and bundle id.
  const appInfoMemos = new Map<string, { bundleId: string | null; name: string } | null>();
  const appInfoInflight = new Set<string>();
  const lookupAppInfo = (appPath: string) => {
    if (appInfoMemos.has(appPath)) {
      return appInfoMemos.get(appPath) ?? null;
    }
    if (!appInfoInflight.has(appPath)) {
      appInfoInflight.add(appPath);
      void lookupAppInfoLive(appPath)
        .catch(() => null)
        .then((info) => {
          appInfoMemos.set(appPath, info);
          appInfoInflight.delete(appPath);
        });
    }
    return null;
  };

  const watcher = new Watcher({
    home,
    events,
    notifier,
    resolveNames: opts.resolveNames,
    lookupServices,
    lookupAppInfo,
  });

  const source: SnapshotSource = opts.replayDir
    ? new ReplaySnapshotSource(opts.replayDir)
    : new LiveSnapshotSource();

  const loop = new WatchLoop(source, watcher, opts.intervalMs);

  let closed = false;
  const closers: Array<() => void> = [];

  const run: WatchRun = {
    watcher,
    events,
    close: () => {
      if (closed) {
        return;
      }
      closed = true;
      loop.stop();
      for (const closer of closers) {
        closer();
      }
    },
  };

  if (opts.json) {
    events.onEvent((event: WatchEvent) => {
      process.stdout.write(`${JSON.stringify(event)}\n`);
    });
    loop.setTickListener(() => undefined);
    loop.start();
    return run;
  }

  if (opts.ui) {
    const { server, port, token } = await startWebServer(
      { watcher, events, intervalMs: opts.intervalMs, resolveNames: opts.resolveNames },
      opts.port,
    );
    const url = `http://127.0.0.1:${port}/?t=${token}`;
    run.webUrl = url;
    process.stderr.write(`web UI listening at ${url}\n`);
    if (opts.openBrowser) {
      execFile('/usr/bin/open', [url], () => undefined);
    }
    closers.push(() => {
      server.close();
    });
    loop.start();
    return run;
  }

  const tui = new Tui({
    watcher,
    events,
    intervalMs: opts.intervalMs,
    home,
    input: process.stdin,
    output: process.stdout,
    copyToClipboard: copyToClipboardLive,
    onQuit: () => {
      run.close();
    },
    colorEnabled: process.stdout.isTTY && !process.env.NO_COLOR,
  });
  loop.setTickListener(() => tui.render());
  closers.push(() => tui.restore());
  tui.enter();
  loop.start();
  return run;
}
