import { PERMISSION_META, persistenceMeta, type Severity } from './risk.js';
import { appHasActiveFindings } from './audit.js';
import { ALL_SERVICES, type AppAudit, type Audit, type PermissionService } from './types.js';

export interface Colorizer {
  red(text: string): string;
  yellow(text: string): string;
  dim(text: string): string;
  bold(text: string): string;
  enabled: boolean;
}

export function makeColorizer(enabled: boolean): Colorizer {
  const wrap = (code: string) => (text: string) =>
    enabled ? `\u001b[${code}m${text}\u001b[0m` : text;
  return {
    red: wrap('31'),
    yellow: wrap('33'),
    dim: wrap('2'),
    bold: wrap('1'),
    enabled,
  };
}

function severityColor(c: Colorizer, severity: Severity, text: string): string {
  if (severity === 'red') {
    return c.red(text);
  }
  if (severity === 'yellow') {
    return c.yellow(text);
  }
  return c.dim(text);
}

interface RenderRow {
  bullet: 'filled' | 'hollow';
  label: string;
  risk: string;
  severity: Severity;
}

function rowsForApp(audit: AppAudit): RenderRow[] {
  const rows: RenderRow[] = [];
  const ordered = [...ALL_SERVICES].sort((a, b) => PERMISSION_META[b].power - PERMISSION_META[a].power);
  for (const service of ordered) {
    const state = audit.permissions[service as PermissionService];
    if (state === 'granted' || state === 'limited') {
      const meta = PERMISSION_META[service as PermissionService];
      rows.push({
        bullet: 'filled',
        label: state === 'limited' ? `${meta.label} (limited)` : meta.label,
        risk: meta.risk,
        severity: meta.severity,
      });
    }
  }
  for (const finding of audit.persistence) {
    const meta = persistenceMeta(finding);
    const suffix =
      (finding.kind === 'launch-agent' || finding.kind === 'launch-daemon') && finding.keepAlive
        ? ', restarts whenever it quits'
        : '';
    rows.push({
      bullet: 'hollow',
      label: meta.label,
      risk: `${meta.risk}${suffix}`,
      severity: meta.severity,
    });
  }
  return rows;
}

function tagFor(audit: AppAudit): string {
  if (audit.app.tag) {
    return audit.app.tag;
  }
  const reason = audit.app.heuristicReasons[0];
  return reason ? `guessed: ${reason}` : 'guessed AI';
}

function renderApp(audit: AppAudit, c: Colorizer): string[] {
  const lines: string[] = [];
  const name = c.bold(audit.app.name.padEnd(29));
  lines.push(`${name} ${c.dim(tagFor(audit))}`);
  for (const row of rowsForApp(audit)) {
    const bullet = row.bullet === 'filled' ? '●' : '○';
    const head = `  ${bullet} ${row.label.padEnd(16)}`;
    lines.push(`${severityColor(c, row.severity, head)}   ${c.dim(row.risk)}`);
  }
  return lines;
}

function renderEmptyApp(audit: AppAudit, c: Colorizer, permissionsUnknown: boolean): string[] {
  const lines: string[] = [];
  const name = c.bold(audit.app.name.padEnd(29));
  lines.push(`${name} ${c.dim(tagFor(audit))}`);
  const note = permissionsUnknown
    ? 'permissions unknown without Full Disk Access'
    : 'no powerful permissions or background items found';
  lines.push(c.dim(`  ○ ${note}`));
  return lines;
}

export function renderAudit(
  audit: Audit,
  options: { color: Colorizer; all?: boolean; fdaNotice: boolean },
): string {
  const c = options.color;
  const out: string[] = [];
  const total = audit.apps.length;
  const fda = audit.fullDiskAccess === 'yes' ? 'yes' : 'no';
  out.push(c.bold(`ai-app-audit  ·  ${total} AI apps found  ·  Full Disk Access: ${fda}`));
  out.push('');

  if (options.fdaNotice) {
    out.push(
      c.yellow('! Full Disk Access is off for this terminal, so permission data is incomplete.'),
    );
    out.push(
      c.yellow(
        '  Fix: System Settings > Privacy & Security > Full Disk Access > enable your terminal app, then rerun.',
      ),
    );
    out.push('');
  }

  if (audit.userScopeGap) {
    out.push(
      c.dim('note: macOS 27 does not expose camera, microphone or automation grants on this build.'),
    );
    out.push(
      c.dim('      ai-app-audit reads them through tccutil list automatically where macOS offers it.'),
    );
    out.push('');
  }

  const permissionsUnknown = !audit.tccReadable;
  const sections: string[] = [];
  for (const appAudit of audit.apps) {
    const notable = appHasActiveFindings(appAudit);
    if (!notable && !options.all) {
      continue;
    }
    const rows = rowsForApp(appAudit);
    if (rows.length === 0) {
      sections.push(renderEmptyApp(appAudit, c, permissionsUnknown).join('\n'));
    } else {
      sections.push(renderApp(appAudit, c).join('\n'));
    }
  }
  if (sections.length > 0) {
    out.push(sections.join('\n\n'));
  }

  const guessSections: string[] = [];
  for (const appAudit of audit.possiblyAi) {
    const notable = appHasActiveFindings(appAudit);
    if (!notable && !options.all) {
      continue;
    }
    const rows = rowsForApp(appAudit);
    if (rows.length === 0) {
      guessSections.push(renderEmptyApp(appAudit, c, permissionsUnknown).join('\n'));
    } else {
      guessSections.push(renderApp(appAudit, c).join('\n'));
    }
  }
  if (guessSections.length > 0) {
    out.push('');
    out.push(c.dim('Possibly AI (guessed by name or bundled models):'));
    out.push(guessSections.join('\n\n'));
  }

  out.push('');
  out.push(renderSummary(audit, c));
  out.push(c.dim('Read-only. Nothing left this Mac.'));
  out.push('');
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function renderSummary(audit: Audit, c: Colorizer): string {
  const s = audit.summary;
  const parts: string[] = [];
  if (s.fullDisk > 0) {
    parts.push(`${s.fullDisk} can read all your files`);
  }
  if (s.screen > 0) {
    parts.push(`${s.screen} can see your screen`);
  }
  if (s.controlInput > 0) {
    parts.push(`${s.controlInput} can control input`);
  }
  if (s.camera > 0) {
    parts.push(`${s.camera} can see you`);
  }
  if (s.microphone > 0) {
    parts.push(`${s.microphone} can hear you`);
  }
  if (s.startAtLogin > 0) {
    parts.push(`${s.startAtLogin} start at login`);
  }
  if (parts.length === 0) {
    if (!audit.tccReadable) {
      return c.bold('Summary: permission data unavailable without Full Disk Access, nothing else notable found.');
    }
    return c.bold('Summary: no powerful permissions found on audited AI apps.');
  }
  return c.bold(`Summary: ${parts.join(', ')}.`);
}

export function jsonReport(audit: Audit, toolVersion: string): string {
  const report = {
    schemaVersion: 1,
    tool: 'ai-app-audit',
    toolVersion,
    host: {
      macosVersion: audit.macosVersion,
      fullDiskAccess: audit.fullDiskAccess,
      tccReadable: audit.tccReadable,
      coverage: {
        userScope: audit.coverage.userScope,
        systemScope: audit.coverage.systemScope,
        tccutil: audit.coverage.tccutil,
        macosMajor: audit.coverage.macosMajor,
      },
      userScopeGap: audit.userScopeGap,
    },
    apps: audit.apps.map(serializeApp),
    possiblyAi: audit.possiblyAi.map((a) => ({
      ...serializeApp(a),
      heuristicReasons: a.app.heuristicReasons,
    })),
    summary: audit.summary,
  };
  return `${JSON.stringify(report, null, 2)}\n`;
}

function serializeApp(audit: AppAudit) {
  return {
    name: audit.app.name,
    bundleId: audit.app.bundleId,
    path: audit.app.path,
    version: audit.app.version ?? null,
    tag: audit.app.tag ?? null,
    permissions: audit.permissions,
    persistence: audit.persistence.map((p) => ({
      kind: p.kind,
      label: p.label,
      detail: p.detail,
      runAtLoad: p.runAtLoad ?? null,
      keepAlive: p.keepAlive ?? null,
    })),
  };
}
