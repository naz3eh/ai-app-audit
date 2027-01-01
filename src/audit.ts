import { attributeClient } from './attribute.js';
import { PERMISSION_META, persistenceMeta } from './risk.js';
import { SERVICE_MAP } from './tcc.js';
import {
  ALL_SERVICES,
  type AppAudit,
  type Audit,
  type InstalledApp,
  type LaunchItem,
  type PermissionService,
  type PermissionState,
  type PersistenceFinding,
  type RawScan,
  type SummaryCounts,
  type TccResult,
  type TccRow,
} from './types.js';

function attributeLaunchItem(item: LaunchItem, apps: InstalledApp[]): InstalledApp | null {
  const byLabel = attributeClient(item.label, 0, apps);
  if (byLabel) {
    return byLabel;
  }
  if (item.program) {
    return attributeClient(item.program, 1, apps);
  }
  return null;
}

function serviceReadable(service: PermissionService, tcc: TccResult): boolean {
  if (tcc.tccutilRan) {
    return true;
  }
  const scope = PERMISSION_META[service].scope;
  if (scope === 'system') {
    return tcc.systemDb.readable;
  }
  return tcc.userDb.readable;
}

interface AttributedRow {
  row: TccRow;
  owner: InstalledApp;
}

function permissionState(
  service: PermissionService,
  app: InstalledApp,
  rows: AttributedRow[],
  tcc: TccResult,
): PermissionState {
  const serviceKey = Object.keys(SERVICE_MAP).find((k) => SERVICE_MAP[k] === service);
  const mine = rows.filter((r) => r.row.service === serviceKey && r.owner.bundleId === app.bundleId);
  const states = mine.map((r) => r.row.state);
  if (states.includes('granted')) {
    return 'granted';
  }
  if (states.includes('limited')) {
    return 'limited';
  }
  if (states.includes('denied')) {
    return 'denied';
  }
  return serviceReadable(service, tcc) ? 'none' : 'unknown';
}

function persistenceForApp(app: InstalledApp, scan: RawScan, apps: InstalledApp[]): PersistenceFinding[] {
  const findings: PersistenceFinding[] = [];
  for (const item of scan.launchItems) {
    const owner = attributeLaunchItem(item, apps);
    if (owner && owner.bundleId === app.bundleId) {
      findings.push({
        kind: item.domain === 'system-daemon' ? 'launch-daemon' : 'launch-agent',
        label: item.label,
        detail: item.plistPath,
        runAtLoad: item.runAtLoad,
        keepAlive: item.keepAlive,
      });
    }
  }
  for (const helper of app.helpers) {
    findings.push({
      kind: helper.kind === 'login-item' ? 'login-item' : 'helper',
      label: helper.name,
      detail: helper.path,
    });
  }
  return findings;
}

function computePower(permissions: Record<PermissionService, PermissionState>, persistence: PersistenceFinding[]): number {
  let score = 0;
  for (const service of ALL_SERVICES) {
    const state = permissions[service];
    if (state === 'granted' || state === 'limited') {
      score += PERMISSION_META[service].power;
    }
  }
  for (const finding of persistence) {
    score += persistenceMeta(finding).power;
  }
  return score;
}

function auditApp(
  app: InstalledApp,
  scan: RawScan,
  apps: InstalledApp[],
  rows: AttributedRow[],
): AppAudit {
  const permissions = {} as Record<PermissionService, PermissionState>;
  for (const service of ALL_SERVICES) {
    permissions[service] = permissionState(service, app, rows, scan.tcc);
  }
  const persistence = persistenceForApp(app, scan, apps);
  return {
    app,
    permissions,
    persistence,
    powerScore: computePower(permissions, persistence),
  };
}

function summarize(audits: AppAudit[]): SummaryCounts {
  const active = (a: AppAudit, s: PermissionService) =>
    a.permissions[s] === 'granted' || a.permissions[s] === 'limited';
  const hasPersistence = (a: AppAudit) =>
    a.persistence.some((p) => p.kind === 'launch-agent' || p.kind === 'launch-daemon');
  return {
    screen: audits.filter((a) => active(a, 'screenRecording')).length,
    controlInput: audits.filter(
      (a) => active(a, 'accessibility') || active(a, 'inputMonitoring') || active(a, 'automation'),
    ).length,
    fullDisk: audits.filter((a) => active(a, 'fullDiskAccess')).length,
    microphone: audits.filter((a) => active(a, 'microphone')).length,
    camera: audits.filter((a) => active(a, 'camera')).length,
    startAtLogin: audits.filter(hasPersistence).length,
  };
}

function byPowerThenName(a: AppAudit, b: AppAudit): number {
  if (b.powerScore !== a.powerScore) {
    return b.powerScore - a.powerScore;
  }
  return a.app.name.localeCompare(b.app.name);
}

export function analyze(scan: RawScan, options: { macosVersion?: string } = {}): Audit {
  const all = scan.apps;
  const rows: AttributedRow[] = [];
  for (const row of scan.tcc.rows) {
    const owner = attributeClient(row.client, row.clientType, all);
    if (owner) {
      rows.push({ row, owner });
    }
  }

  const known = all.filter((a) => !a.heuristic);
  const heuristicApps = all.filter((a) => a.heuristic);
  const apps = known.map((app) => auditApp(app, scan, all, rows)).sort(byPowerThenName);
  const possiblyAi = heuristicApps.map((app) => auditApp(app, scan, all, rows)).sort(byPowerThenName);

  const macosMajor = parseMacosMajor(options.macosVersion ?? '');
  const userScope = scan.tcc.tccutilRan || scan.tcc.userDb.readable;
  const systemScope = scan.tcc.tccutilRan || scan.tcc.systemDb.readable;
  return {
    apps,
    possiblyAi,
    fullDiskAccess: scan.tcc.systemDb.readable ? 'yes' : 'no',
    tccReadable: scan.tcc.systemDb.readable || scan.tcc.userDb.readable || scan.tcc.tccutilRan,
    macosVersion: options.macosVersion ?? '',
    coverage: {
      userScope,
      systemScope,
      tccutil: scan.tcc.tccutilRan,
      macosMajor,
    },
    userScopeGap: macosMajor !== null && macosMajor >= 27 && !scan.tcc.tccutilRan && !scan.tcc.userDb.readable,
    summary: summarize(apps),
  };
}

export function parseMacosMajor(version: string): number | null {
  const match = /^(\d+)/.exec(version.trim());
  if (!match || !match[1]) {
    return null;
  }
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : null;
}

export function appHasActiveFindings(audit: AppAudit): boolean {
  const activePermission = ALL_SERVICES.some(
    (s) => audit.permissions[s] === 'granted' || audit.permissions[s] === 'limited',
  );
  const activePersistence = audit.persistence.some(
    (p) => p.kind === 'launch-agent' || p.kind === 'launch-daemon',
  );
  return activePermission || activePersistence;
}
