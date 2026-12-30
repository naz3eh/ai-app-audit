import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sqliteQuery } from './sqlite.js';
import { mapLimit } from './util.js';
import type { PermissionService, TccResult, TccRow, TccRowState, TccDbReport } from './types.js';

export const SERVICE_MAP: Record<string, PermissionService> = {
  kTCCServiceScreenCapture: 'screenRecording',
  kTCCServiceAccessibility: 'accessibility',
  kTCCServiceSystemPolicyAllFiles: 'fullDiskAccess',
  kTCCServiceCamera: 'camera',
  kTCCServiceMicrophone: 'microphone',
  kTCCServiceListenEvent: 'inputMonitoring',
  kTCCServiceAppleEvents: 'automation',
};

const TRACKED_SERVICES = Object.keys(SERVICE_MAP);

export function userDbPath(home?: string): string {
  return join(home ?? homedir(), 'Library', 'Application Support', 'com.apple.TCC', 'TCC.db');
}

export function systemDbPath(): string {
  return join('/', 'Library', 'Application Support', 'com.apple.TCC', 'TCC.db');
}

export function normalizeAuthValue(value: unknown): TccRowState {
  const n = typeof value === 'number' ? value : Number(value);
  if (n === 2) {
    return 'granted';
  }
  if (n === 3) {
    return 'limited';
  }
  return 'denied';
}

export function normalizeAllowed(value: unknown): TccRowState {
  const n = typeof value === 'number' ? value : Number(value);
  return n === 1 ? 'granted' : 'denied';
}

export interface RawAccessRow {
  service?: unknown;
  client?: unknown;
  client_type?: unknown;
  auth_value?: unknown;
  allowed?: unknown;
}

export function parseAccessRows(
  rows: RawAccessRow[],
  schema: 'auth_value' | 'allowed',
  source: TccRow['source'],
): TccRow[] {
  const out: TccRow[] = [];
  for (const row of rows) {
    if (typeof row.service !== 'string' || typeof row.client !== 'string') {
      continue;
    }
    if (!(row.service in SERVICE_MAP)) {
      continue;
    }
    const clientType = row.client_type === 1 || row.client_type === '1' ? 1 : 0;
    const state =
      schema === 'auth_value' ? normalizeAuthValue(row.auth_value) : normalizeAllowed(row.allowed);
    out.push({ service: row.service, client: row.client, clientType, state, source });
  }
  return out;
}

export function detectSchema(columns: string[]): 'auth_value' | 'allowed' | 'unknown' {
  if (columns.includes('auth_value')) {
    return 'auth_value';
  }
  if (columns.includes('allowed')) {
    return 'allowed';
  }
  return 'unknown';
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function readTccDb(
  path: string,
  source: 'user-db' | 'system-db',
): Promise<{ report: TccDbReport; rows: TccRow[] }> {
  const exists = await pathExists(path);
  const report: TccDbReport = { path, exists, readable: false, schema: 'unknown' };
  if (!exists) {
    return { report, rows: [] };
  }

  const pragma = await sqliteQuery(path, 'PRAGMA table_info(access);');
  if (!pragma.ok) {
    return { report, rows: [] };
  }
  const columns = pragma.rows
    .map((r) => r.name)
    .filter((n): n is string => typeof n === 'string');
  const schema = detectSchema(columns);
  report.schema = schema;
  if (schema === 'unknown') {
    return { report, rows: [] };
  }

  const stateColumn = schema === 'auth_value' ? 'auth_value' : 'allowed';
  const serviceList = TRACKED_SERVICES.map((s) => `'${s}'`).join(', ');
  const query = `SELECT service, client, client_type, ${stateColumn} FROM access WHERE service IN (${serviceList});`;
  const result = await sqliteQuery(path, query);
  if (!result.ok) {
    return { report, rows: [] };
  }
  report.readable = true;
  return { report, rows: parseAccessRows(result.rows as RawAccessRow[], schema, source) };
}

export interface TccutilResult {
  stdout: string;
  stderr: string;
  code: number;
}

export type TccutilRunner = (args: string[]) => Promise<TccutilResult>;

function runTccutil(args: string[]): Promise<TccutilResult> {
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/tccutil',
      args,
      { timeout: 4000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        let code = 0;
        if (error && typeof error.code === 'number') {
          code = error.code;
        } else if (error) {
          code = -1;
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '', code });
      },
    );
  });
}

export function parseTccutilLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export function tccutilUnsupported(result: { stdout: string; stderr: string; code: number }): boolean {
  const combined = `${result.stdout}\n${result.stderr}`;
  return result.code === 64 || combined.includes('Usage:') || result.code === -1;
}

export function parseTccutilState(stdout: string, code: number): TccRowState | null {
  const text = stdout.trim();
  if (text === 'granted') {
    return 'granted';
  }
  if (text === 'denied') {
    return 'denied';
  }
  if (text === 'limited') {
    return 'limited';
  }
  if (code === 0) {
    return 'granted';
  }
  if (code === 1) {
    return 'denied';
  }
  if (code === 2) {
    return 'limited';
  }
  return null;
}

export async function collectTccutilRows(
  clientFilter?: (client: string, clientType: 0 | 1) => boolean,
  runner: TccutilRunner = runTccutil,
): Promise<{ rows: TccRow[]; supported: boolean; ran: boolean }> {
  const probe = await runner(['list']);
  if (tccutilUnsupported(probe)) {
    return { rows: [], supported: false, ran: false };
  }

  const unprefixed = new Map<string, string>();
  for (const full of TRACKED_SERVICES) {
    unprefixed.set(full.replace(/^kTCCService/, ''), full);
  }

  const listedServices = parseTccutilLines(probe.stdout).filter((s) => unprefixed.has(s));
  const rows: TccRow[] = [];

  for (const service of listedServices) {
    const clientsResult = await runner(['list', '-s', service]);
    if (clientsResult.code !== 0 && parseTccutilLines(clientsResult.stdout).length === 0) {
      continue;
    }
    const clients = [...new Set(parseTccutilLines(clientsResult.stdout))];
    const candidates = clients.filter((client) => {
      if (!clientFilter) {
        return true;
      }
      const clientType = client.startsWith('/') ? 1 : 0;
      return clientFilter(client, clientType);
    });

    const states = await mapLimit(candidates, 8, async (client) => {
      const detail = await runner(['list', '-s', service, '-b', client]);
      const state = parseTccutilState(detail.stdout, detail.code);
      return { client, state };
    });

    const fullService = unprefixed.get(service);
    if (!fullService) {
      continue;
    }
    for (const { client, state } of states) {
      if (!state) {
        continue;
      }
      rows.push({
        service: fullService,
        client,
        clientType: client.startsWith('/') ? 1 : 0,
        state,
        source: 'tccutil',
      });
    }
  }

  return { rows, supported: true, ran: true };
}

export function mergeTccRows(rows: TccRow[]): TccRow[] {
  const rank: Record<TccRowState, number> = { granted: 3, limited: 2, denied: 1 };
  const byKey = new Map<string, TccRow>();
  for (const row of rows) {
    const key = `${row.service}	${row.client}`;
    const existing = byKey.get(key);
    if (!existing || rank[row.state] > rank[existing.state]) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()];
}

export async function collectTcc(options: {
  home?: string;
  clientFilter?: (client: string, clientType: 0 | 1) => boolean;
  skipTccutil?: boolean;
  skipDbs?: boolean;
}): Promise<TccResult> {
  const [user, system] = await Promise.all([
    options.skipDbs
      ? { report: { path: userDbPath(options.home), exists: false, readable: false, schema: 'unknown' as const }, rows: [] as TccRow[] }
      : readTccDb(userDbPath(options.home), 'user-db'),
    options.skipDbs
      ? { report: { path: systemDbPath(), exists: false, readable: false, schema: 'unknown' as const }, rows: [] as TccRow[] }
      : readTccDb(systemDbPath(), 'system-db'),
  ]);

  let tccutil = { rows: [] as TccRow[], supported: false, ran: false };
  if (!options.skipTccutil) {
    tccutil = await collectTccutilRows(options.clientFilter);
  }

  return {
    rows: mergeTccRows([...user.rows, ...system.rows, ...tccutil.rows]),
    userDb: user.report,
    systemDb: system.report,
    tccutilSupported: tccutil.supported,
    tccutilRan: tccutil.ran,
  };
}
