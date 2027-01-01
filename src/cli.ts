#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './audit.js';
import { collectScan } from './collect.js';
import { loadFixture } from './fixture.js';
import { jsonReport, makeColorizer, renderAudit } from './render.js';
import { parseWatchArgs, runWatch } from './watch/watch.js';

interface CliOptions {
  json: boolean;
  all: boolean;
  color: boolean;
  help: boolean;
  version: boolean;
  fixtureDir?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    json: false,
    all: false,
    color: true,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--json':
        options.json = true;
        break;
      case '--all':
        options.all = true;
        break;
      case '--no-color':
        options.color = false;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      case '--fixture':
        i += 1;
        options.fixtureDir = argv[i];
        break;
      default:
        if (arg && arg.startsWith('--fixture=')) {
          options.fixtureDir = arg.slice('--fixture='.length);
        } else if (arg) {
          process.stderr.write(`ai-app-audit: unknown flag ${arg}\n`);
          process.exitCode = 2;
          options.help = true;
        }
    }
  }
  return options;
}

const HELP = `ai-app-audit: list AI desktop apps on this Mac and what they can do.

Usage: ai-app-audit [--json] [--all] [--no-color] [--version] [--help]

  --json       print the audit as JSON (stable schema, see README)
  --all        include apps with no powerful permissions or background items
  --no-color   disable colored output
  --version    print the version
  --help       print this help

Read-only and offline. No sudo needed. Nothing is written but stdout.

ai-app-audit watch: live view of what AI agents are doing right now.

Usage: ai-app-audit watch [--ui] [--port N] [--interval MS] [--no-open]
                          [--no-notify] [--no-resolve] [--json]

  --ui           serve the web UI on 127.0.0.1 instead of the terminal UI
  --port N       first port to try for the web UI (default 4170)
  --interval MS  check interval in milliseconds (default 1000, minimum 500)
  --no-open      do not open the browser automatically with --ui
  --no-notify    disable macOS notifications for secret file access
  --no-resolve   never resolve IP addresses to hostnames
  --json         stream events as NDJSON to stdout, no interface

Watch mode is read-only: it runs ps and lsof and never writes anything.
`;

function toolVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as {
      version?: string;
    };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function colorEnabled(options: CliOptions): boolean {
  if (!options.color) {
    return false;
  }
  if (process.env.NO_COLOR !== undefined) {
    return false;
  }
  if (!process.stdout.isTTY) {
    return false;
  }
  return true;
}

function trapEpipe(): void {
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exit(0);
    }
  });
}

async function main(): Promise<void> {
  trapEpipe();
  const argv = process.argv.slice(2);

  if (argv[0] === 'watch') {
    const { opts, error } = parseWatchArgs(argv.slice(1));
    if (error) {
      process.stderr.write(`ai-app-audit watch: ${error}\n`);
      process.exitCode = 2;
      return;
    }
    const run = await runWatch(opts);
    const shutdown = () => {
      run.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const options = parseArgs(argv);
  const version = toolVersion();

  if (options.version) {
    process.stdout.write(`ai-app-audit ${version}\n`);
    return;
  }
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  let scan;
  let hostVersion = '';
  if (options.fixtureDir) {
    const fixture = await loadFixture(options.fixtureDir);
    scan = fixture.scan;
    hostVersion = fixture.macosVersion;
  } else {
    const collected = await collectScan();
    scan = collected.scan;
    hostVersion = collected.version;
  }

  const audit = analyze(scan, { macosVersion: hostVersion });
  const tcc = scan.tcc;
  const fdaNotice =
    !tcc.tccutilRan &&
    ((tcc.userDb.exists && !tcc.userDb.readable) || (tcc.systemDb.exists && !tcc.systemDb.readable));

  if (options.json) {
    process.stdout.write(jsonReport(audit, version));
    return;
  }

  const colorizer = makeColorizer(colorEnabled(options));
  process.stdout.write(renderAudit(audit, { color: colorizer, all: options.all, fdaNotice }));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`ai-app-audit: ${message}\n`);
  process.exitCode = 1;
});
