import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseAccessRows, mergeTccRows } from './tcc.js';
import { parseLaunchPlist } from './launch-items.js';
import type {
  InstalledApp,
  LaunchItem,
  RawScan,
  TccDbReport,
  TccResult,
  TccRow,
  TccRowState,
} from './types.js';

interface FixtureDb {
  exists?: boolean;
  readable?: boolean;
  schema?: 'auth_value' | 'allowed' | 'unknown';
  rows?: Record<string, unknown>[];
  path?: string;
}

interface FixtureTcc {
  userDb?: FixtureDb;
  systemDb?: FixtureDb;
  tccutil?: {
    supported?: boolean;
    ran?: boolean;
    rows?: Array<{ service: string; client: string; clientType?: 0 | 1; state: TccRowState }>;
  };
}

function loadDbReport(
  fixture: FixtureDb | undefined,
  defaultPath: string,
  source: 'user-db' | 'system-db',
): { report: TccDbReport; rows: TccRow[] } {
  if (!fixture) {
    return {
      report: { path: defaultPath, exists: false, readable: false, schema: 'unknown' },
      rows: [],
    };
  }
  const schema = fixture.schema ?? 'unknown';
  const report: TccDbReport = {
    path: fixture.path ?? defaultPath,
    exists: fixture.exists ?? false,
    readable: fixture.readable ?? false,
    schema,
  };
  if (!report.readable || schema === 'unknown') {
    return { report, rows: [] };
  }
  const rows = parseAccessRows(fixture.rows ?? [], schema, source);
  return { report, rows };
}

export interface FixtureScan {
  scan: RawScan;
  macosVersion: string;
}

async function readJsonOrNull(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

export async function loadFixture(dir: string): Promise<FixtureScan> {
  const appsRaw = JSON.parse(await readFile(join(dir, 'apps.json'), 'utf8')) as unknown;
  const tccRaw = JSON.parse(await readFile(join(dir, 'tcc.json'), 'utf8')) as FixtureTcc;
  const launchRaw = JSON.parse(await readFile(join(dir, 'launch-items.json'), 'utf8')) as unknown;
  const metaRaw = (await readJsonOrNull(join(dir, 'meta.json'))) as { macosVersion?: unknown } | null;
  const macosVersion = metaRaw && typeof metaRaw.macosVersion === 'string' ? metaRaw.macosVersion : '';

  const apps = (Array.isArray(appsRaw) ? appsRaw : []) as InstalledApp[];

  const userDbPath = '~/Library/Application Support/com.apple.TCC/TCC.db';
  const systemDbPath = '/Library/Application Support/com.apple.TCC/TCC.db';
  const user = loadDbReport(tccRaw.userDb, userDbPath, 'user-db');
  const system = loadDbReport(tccRaw.systemDb, systemDbPath, 'system-db');

  const tccutilRows: TccRow[] = (tccRaw.tccutil?.rows ?? [])
    .filter((r) => typeof r.service === 'string' && typeof r.client === 'string')
    .map((r) => ({
      service: r.service,
      client: r.client,
      clientType: r.clientType === 1 || r.client.startsWith('/') ? 1 : 0,
      state: r.state,
      source: 'tccutil' as const,
    }));

  const tcc: TccResult = {
    rows: mergeTccRows([...user.rows, ...system.rows, ...tccutilRows]),
    userDb: user.report,
    systemDb: system.report,
    tccutilSupported: tccRaw.tccutil?.supported ?? false,
    tccutilRan: tccRaw.tccutil?.ran ?? false,
  };

  const launchItems: LaunchItem[] = [];
  if (Array.isArray(launchRaw)) {
    for (const entry of launchRaw) {
      const e = entry as { path?: string; domain?: LaunchItem['domain']; plist?: unknown };
      if (!e.path || !e.domain) {
        continue;
      }
      const parsed = parseLaunchPlist(e.plist, e.path, e.domain);
      if (parsed) {
        launchItems.push(parsed);
      }
    }
  }

  return { scan: { apps, tcc, launchItems }, macosVersion };
}
