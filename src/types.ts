export type PermissionService =
  | 'screenRecording'
  | 'accessibility'
  | 'fullDiskAccess'
  | 'camera'
  | 'microphone'
  | 'inputMonitoring'
  | 'automation';

export const ALL_SERVICES: PermissionService[] = [
  'screenRecording',
  'accessibility',
  'fullDiskAccess',
  'camera',
  'microphone',
  'inputMonitoring',
  'automation',
];

export type PermissionState = 'granted' | 'limited' | 'denied' | 'none' | 'unknown';

export interface KnownApp {
  name: string;
  bundleId: string;
  tag: string;
}

export interface Helper {
  kind: 'login-item' | 'launch-service' | 'embedded-app';
  name: string;
  path: string;
}

export interface InstalledApp {
  name: string;
  bundleId: string;
  path: string;
  version?: string;
  tag?: string;
  heuristic: boolean;
  heuristicReasons: string[];
  helpers: Helper[];
}

export type TccRowState = 'granted' | 'limited' | 'denied';

export interface TccRow {
  service: string;
  client: string;
  clientType: 0 | 1;
  state: TccRowState;
  source: 'user-db' | 'system-db' | 'tccutil';
}

export interface TccDbReport {
  path: string;
  exists: boolean;
  readable: boolean;
  schema: 'auth_value' | 'allowed' | 'unknown';
}

export interface TccResult {
  rows: TccRow[];
  userDb: TccDbReport;
  systemDb: TccDbReport;
  tccutilSupported: boolean;
  tccutilRan: boolean;
}

export interface LaunchItem {
  plistPath: string;
  label: string;
  program?: string;
  programArguments?: string[];
  runAtLoad: boolean;
  keepAlive: boolean;
  domain: 'user-agent' | 'system-agent' | 'system-daemon';
}

export interface RawScan {
  apps: InstalledApp[];
  tcc: TccResult;
  launchItems: LaunchItem[];
}

export interface PersistenceFinding {
  kind: 'launch-agent' | 'launch-daemon' | 'login-item' | 'helper';
  label: string;
  detail: string;
  runAtLoad?: boolean;
  keepAlive?: boolean;
}

export interface AppAudit {
  app: InstalledApp;
  permissions: Record<PermissionService, PermissionState>;
  persistence: PersistenceFinding[];
  powerScore: number;
}

export interface AuditCoverage {
  userScope: boolean;
  systemScope: boolean;
  tccutil: boolean;
  macosMajor: number | null;
}

export interface Audit {
  apps: AppAudit[];
  possiblyAi: AppAudit[];
  fullDiskAccess: 'yes' | 'no';
  tccReadable: boolean;
  macosVersion: string;
  coverage: AuditCoverage;
  userScopeGap: boolean;
  summary: SummaryCounts;
}

export interface SummaryCounts {
  screen: number;
  controlInput: number;
  fullDisk: number;
  microphone: number;
  camera: number;
  startAtLogin: number;
}
