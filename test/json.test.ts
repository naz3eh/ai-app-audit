import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/audit.js';
import { loadFixture } from '../src/fixture.js';
import { jsonReport } from '../src/render.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'test', 'fixtures');

const SERVICES = [
  'screenRecording',
  'accessibility',
  'fullDiskAccess',
  'camera',
  'microphone',
  'inputMonitoring',
  'automation',
];

test('json: stable schema shape', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan, { macosVersion: '27.0.1' });
  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));

  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.tool, 'ai-app-audit');
  assert.equal(parsed.toolVersion, '0.1.0');
  assert.equal(parsed.host.fullDiskAccess, 'yes');
  assert.equal(parsed.host.macosVersion, '27.0.1');
  assert.ok(Array.isArray(parsed.apps));
  assert.ok(Array.isArray(parsed.possiblyAi));
  assert.equal(typeof parsed.summary.screen, 'number');
});

test('json: every app carries all seven permission states', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));
  const valid = new Set(['granted', 'limited', 'denied', 'none', 'unknown']);
  for (const app of parsed.apps) {
    assert.equal(typeof app.name, 'string');
    assert.equal(typeof app.bundleId, 'string');
    for (const service of SERVICES) {
      assert.ok(valid.has(app.permissions[service]), `${app.name}.${service} valid state`);
    }
    assert.ok(Array.isArray(app.persistence));
  }
});

test('json: fda-denied path reports unknown never none', async () => {
  const { scan } = await loadFixture(join(fixtures, 'fda-denied'));
  const audit = analyze(scan);
  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));
  const claude = parsed.apps.find((a: { bundleId: string }) => a.bundleId === 'com.anthropic.claudefordesktop');
  for (const service of SERVICES) {
    assert.equal(claude.permissions[service], 'unknown');
  }
  assert.equal(parsed.host.fullDiskAccess, 'no');
  assert.equal(parsed.host.tccReadable, false);
});

test('json: possibly-ai apps carry heuristic reasons', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));
  assert.equal(parsed.possiblyAi.length, 1);
  assert.deepEqual(parsed.possiblyAi[0].heuristicReasons, ['name contains "gpt"']);
});

test('json: includes quiet apps without needing all flag', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const parsed = JSON.parse(jsonReport(audit, '0.1.0'));
  assert.ok(parsed.apps.some((a: { bundleId: string }) => a.bundleId === 'notion.id'));
});
