import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, appHasActiveFindings } from '../src/audit.js';
import { loadFixture } from '../src/fixture.js';
import { PERMISSION_META } from '../src/risk.js';
import { ALL_SERVICES } from '../src/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'test', 'fixtures');

test('analyze: demo fixture attributes permissions to the right apps', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan, { macosVersion: '27.0.1' });

  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.ok(claude);
  assert.equal(claude.permissions.screenRecording, 'granted');
  assert.equal(claude.permissions.accessibility, 'granted');
  assert.equal(claude.permissions.fullDiskAccess, 'granted');
  assert.equal(claude.permissions.camera, 'none');

  const chatgpt = audit.apps.find((a) => a.app.bundleId === 'com.openai.codex');
  assert.ok(chatgpt);
  assert.equal(chatgpt.permissions.camera, 'limited');
  assert.equal(chatgpt.permissions.microphone, 'granted');

  const cursor = audit.apps.find((a) => a.app.bundleId === 'com.todesktop.230313mzl4w4u92');
  assert.ok(cursor);
  assert.equal(cursor.permissions.screenRecording, 'denied');
  assert.equal(cursor.permissions.microphone, 'none');
});

test('analyze: helper bundle id rows attribute to the parent app', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.equal(claude?.permissions.fullDiskAccess, 'granted');
});

test('analyze: spotify rows never leak into AI apps', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  for (const app of audit.apps) {
    if (app.app.bundleId === 'com.granola.app' || app.app.bundleId === 'com.superduper.superwhisper' || app.app.bundleId === 'com.openai.codex') {
      continue;
    }
    assert.notEqual(app.permissions.microphone, 'granted', `${app.app.name} should not have mic`);
  }
});

test('analyze: launch items attribute, shared updaters do not', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  const agents = claude?.persistence.filter((p) => p.kind === 'launch-agent') ?? [];
  assert.equal(agents.length, 1);
  assert.equal(agents[0]?.label, 'com.anthropic.claudefordesktop.login');

  const superwhisper = audit.apps.find((a) => a.app.bundleId === 'com.superduper.superwhisper');
  const swAgents = superwhisper?.persistence.filter((p) => p.kind === 'launch-agent') ?? [];
  assert.equal(swAgents.length, 1);
  assert.equal(swAgents[0]?.keepAlive, true);

  const googleKeystoneAttributed = audit.apps.some((a) =>
    a.persistence.some((p) => p.label.includes('keystone')),
  );
  assert.equal(googleKeystoneAttributed, false);
});

test('analyze: power ordering puts full disk, screen and input first', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  assert.equal(audit.apps[0]?.app.bundleId, 'com.superduper.superwhisper');
  assert.equal(audit.apps[1]?.app.bundleId, 'com.anthropic.claudefordesktop');
  const powerScores = audit.apps.map((a) => a.powerScore);
  for (let i = 1; i < powerScores.length; i += 1) {
    assert.ok((powerScores[i - 1] ?? 0) >= (powerScores[i] ?? 0), 'sorted by power descending');
  }
});

test('analyze: summary counts distinct apps per capability', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  assert.equal(audit.summary.screen, 2);
  assert.equal(audit.summary.controlInput, 3);
  assert.equal(audit.summary.fullDisk, 2);
  assert.equal(audit.summary.microphone, 3);
  assert.equal(audit.summary.camera, 1);
  assert.equal(audit.summary.startAtLogin, 2);
});

test('analyze: fda-denied fixture marks permissions unknown, never none', async () => {
  const { scan } = await loadFixture(join(fixtures, 'fda-denied'));
  const audit = analyze(scan);
  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.ok(claude);
  for (const service of ALL_SERVICES) {
    assert.equal(claude.permissions[service], 'unknown', `${service} must be unknown`);
  }
  assert.equal(audit.fullDiskAccess, 'no');
  assert.equal(audit.tccReadable, false);
});

test('analyze: launch agents still surface when permission data is missing', async () => {
  const { scan } = await loadFixture(join(fixtures, 'fda-denied'));
  const audit = analyze(scan);
  const claude = audit.apps.find((a) => a.app.bundleId === 'com.anthropic.claudefordesktop');
  assert.equal(claude?.persistence.some((p) => p.kind === 'launch-agent'), true);
  assert.equal(appHasActiveFindings(claude!), true);
});

test('risk meta covers every service with a plain-english line', () => {
  for (const service of ALL_SERVICES) {
    const meta = PERMISSION_META[service];
    assert.ok(meta.label.length > 0);
    assert.ok(meta.risk.length > 0);
    assert.ok(['red', 'yellow', 'dim'].includes(meta.severity));
  }
  assert.equal(PERMISSION_META.screenRecording.severity, 'red');
  assert.equal(PERMISSION_META.microphone.severity, 'yellow');
});
