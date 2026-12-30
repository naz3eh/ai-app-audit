import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, parseMacosMajor } from '../src/audit.js';
import { loadFixture } from '../src/fixture.js';
import { collectTccutilRows, type TccutilRunner } from '../src/tcc.js';
import { buildClientFilter } from '../src/attribute.js';
import { jsonReport, makeColorizer, renderAudit } from '../src/render.js';
import type { InstalledApp } from '../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'test', 'fixtures');

test('parseMacosMajor parses version strings', () => {
  assert.equal(parseMacosMajor('27.0.1'), 27);
  assert.equal(parseMacosMajor('15.2'), 15);
  assert.equal(parseMacosMajor(''), null);
  assert.equal(parseMacosMajor('garbage'), null);
});

test('macos27 + FDA: system-scope services resolve, user-scope stay unknown', async () => {
  const { scan, macosVersion } = await loadFixture(join(fixtures, 'macos27-fda'));
  const audit = analyze(scan, { macosVersion });

  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.ok(claude);
  assert.equal(claude.permissions.screenRecording, 'granted');
  assert.equal(claude.permissions.accessibility, 'none');
  assert.equal(claude.permissions.camera, 'unknown');
  assert.equal(claude.permissions.microphone, 'unknown');
  assert.equal(claude.permissions.automation, 'unknown');

  assert.equal(audit.userScopeGap, true);
  assert.equal(audit.coverage.systemScope, true);
  assert.equal(audit.coverage.userScope, false);
  assert.equal(audit.coverage.tccutil, false);
  assert.equal(audit.coverage.macosMajor, 27);
});

test('macos27 + FDA: gap note explains the sealed services', async () => {
  const { scan, macosVersion } = await loadFixture(join(fixtures, 'macos27-fda'));
  const audit = analyze(scan, { macosVersion });
  const out = renderAudit(audit, { color: makeColorizer(false), fdaNotice: false });
  assert.match(out, /macOS 27 does not expose camera, microphone or automation grants/);
  assert.match(out, /tccutil list/);
  assert.match(out, /Screen Recording\s+can see everything on your screen/);
});

test('macos27 + tccutil: full coverage without any Full Disk Access', async () => {
  const { scan, macosVersion } = await loadFixture(join(fixtures, 'macos27-tccutil'));
  const audit = analyze(scan, { macosVersion });

  assert.equal(audit.userScopeGap, false);
  assert.equal(audit.coverage.userScope, true);
  assert.equal(audit.coverage.tccutil, true);

  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.ok(claude);
  assert.equal(claude.permissions.screenRecording, 'granted');
  assert.equal(claude.permissions.camera, 'limited');
  assert.equal(claude.permissions.microphone, 'denied');

  const raycast = audit.apps.find((a) => a.app.bundleId === 'com.raycast.macos');
  assert.equal(raycast?.permissions.automation, 'granted');
  assert.equal(raycast?.permissions.accessibility, 'granted');
});

test('macos27 + tccutil: no gap note and no missing-data claims', async () => {
  const { scan, macosVersion } = await loadFixture(join(fixtures, 'macos27-tccutil'));
  const audit = analyze(scan, { macosVersion });
  const out = renderAudit(audit, { color: makeColorizer(false), fdaNotice: false });
  assert.ok(!out.includes('macOS 27 does not expose'), 'no gap note when tccutil covers everything');
  assert.match(out, /Microphone\s+can hear you whenever it runs/);

  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));
  const claude = parsed.apps.find((a: { bundleId: string }) => a.bundleId === 'com.anthropic.claudefordesktop');
  assert.equal(claude.permissions.automation, 'none');
});

test('pre-27 macOS does not produce the gap note', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan, { macosVersion: '15.2.0' });
  assert.equal(audit.userScopeGap, false);
  const out = renderAudit(audit, { color: makeColorizer(false), fdaNotice: false });
  assert.ok(!out.includes('macOS 27 does not expose'));
});

function fakeTccutil(map: Record<string, { out: string; code: number }>): {
  runner: TccutilRunner;
  calls: string[];
} {
  const calls: string[] = [];
  const runner: TccutilRunner = async (args) => {
    const key = args.join(' ');
    calls.push(key);
    const entry = map[key];
    if (!entry) {
      return { stdout: '', stderr: 'tccutil: Usage: tccutil reset SERVICE [BUNDLE_ID]', code: 64 };
    }
    return { stdout: entry.out, stderr: '', code: entry.code };
  };
  return { runner, calls };
}

test('tccutil pipeline: enumerates services, clients and states end to end', async () => {
  const { runner } = fakeTccutil({
    list: { out: 'ScreenCapture\nMicrophone\nAppleEvents\nPhotos\n', code: 0 },
    'list -s ScreenCapture': { out: 'com.anthropic.claudefordesktop\ncom.spotify.client\n', code: 0 },
    'list -s Microphone': { out: 'com.superduper.superwhisper\n', code: 0 },
    'list -s AppleEvents': { out: 'com.raycast.macos\ncom.raycast.macos\n', code: 0 },
    'list -s Photos': { out: '', code: 1 },
    'list -s ScreenCapture -b com.anthropic.claudefordesktop': { out: 'granted\n', code: 0 },
    'list -s ScreenCapture -b com.spotify.client': { out: 'granted\n', code: 0 },
    'list -s Microphone -b com.superduper.superwhisper': { out: 'limited\n', code: 2 },
    'list -s AppleEvents -b com.raycast.macos': { out: 'granted\n', code: 0 },
  });

  const apps: InstalledApp[] = [
    {
      name: 'Claude',
      bundleId: 'com.anthropic.claudefordesktop',
      path: '/Applications/Claude.app',
      heuristic: false,
      heuristicReasons: [],
      helpers: [],
    },
  ];
  const filter = buildClientFilter(apps);
  const { rows, supported, ran } = await collectTccutilRows(undefined, runner);
  assert.equal(supported, true);
  assert.equal(ran, true);

  const screen = rows.find((r) => r.service === 'kTCCServiceScreenCapture' && r.client === 'com.anthropic.claudefordesktop');
  assert.equal(screen?.state, 'granted');
  const mic = rows.find((r) => r.service === 'kTCCServiceMicrophone');
  assert.equal(mic?.state, 'limited');
  const appleEvents = rows.filter((r) => r.service === 'kTCCServiceAppleEvents');
  assert.equal(appleEvents.length, 1);
  assert.equal(filter('com.anthropic.claudefordesktop', 0), true);
});

test('tccutil pipeline: skips state queries for clients outside the filter', async () => {
  const { runner, calls } = fakeTccutil({
    list: { out: 'ScreenCapture\n', code: 0 },
    'list -s ScreenCapture': { out: 'com.anthropic.claudefordesktop\ncom.spotify.client\n', code: 0 },
    'list -s ScreenCapture -b com.anthropic.claudefordesktop': { out: 'granted\n', code: 0 },
    'list -s ScreenCapture -b com.spotify.client': { out: 'granted\n', code: 0 },
  });

  const apps: InstalledApp[] = [
    {
      name: 'Claude',
      bundleId: 'com.anthropic.claudefordesktop',
      path: '/Applications/Claude.app',
      heuristic: false,
      heuristicReasons: [],
      helpers: [],
    },
  ];
  const filter = buildClientFilter(apps);
  const { rows } = await collectTccutilRows(filter, runner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.client, 'com.anthropic.claudefordesktop');
  assert.ok(!calls.some((c) => c.includes('spotify')), 'never queried the irrelevant client state');
});

test('tccutil pipeline: unsupported builds exit 64 and report not supported', async () => {
  const { runner } = fakeTccutil({});
  const { rows, supported, ran } = await collectTccutilRows(undefined, runner);
  assert.equal(supported, false);
  assert.equal(ran, false);
  assert.equal(rows.length, 0);
});

test('tccutil pipeline: path clients get clientType 1', async () => {
  const { runner } = fakeTccutil({
    list: { out: 'SystemPolicyAllFiles\n', code: 0 },
    'list -s SystemPolicyAllFiles': { out: '/Applications/Claude.app/Contents/MacOS/helper\n', code: 0 },
    'list -s SystemPolicyAllFiles -b /Applications/Claude.app/Contents/MacOS/helper': { out: 'granted\n', code: 0 },
  });
  const { rows } = await collectTccutilRows(undefined, runner);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.clientType, 1);
  assert.equal(rows[0]?.service, 'kTCCServiceSystemPolicyAllFiles');
});
