import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/audit.js';
import { loadFixture } from '../src/fixture.js';
import { jsonReport, makeColorizer, renderAudit } from '../src/render.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, '..', '..', 'test', 'fixtures');

async function renderDemo(options: { all?: boolean; fdaNotice?: boolean } = {}) {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan, { macosVersion: '27.0.1' });
  const color = makeColorizer(false);
  return renderAudit(audit, { color, all: options.all ?? false, fdaNotice: options.fdaNotice ?? false });
}

test('render: header uses middle dots and app count', async () => {
  const out = await renderDemo();
  assert.match(out, /ai-app-audit {2}· {2}8 AI apps found {2}· {2}Full Disk Access: yes/);
});

test('render: permission rows carry the plain-english risk lines', async () => {
  const out = await renderDemo();
  assert.match(out, /Screen Recording\s+can see everything on your screen/);
  assert.match(out, /Accessibility\s+can control your mouse and keyboard/);
  assert.match(out, /Microphone\s+can hear you whenever it runs/);
  assert.match(out, /Full Disk Access\s+can read every file you own/);
  assert.match(out, /Login item\s+starts at login and runs in the background/);
});

test('render: hides quiet apps by default, shows them with all', async () => {
  const plain = await renderDemo();
  assert.ok(!plain.includes('Notion'), 'Notion hidden without findings');
  const all = await renderDemo({ all: true });
  assert.ok(all.includes('Notion'), 'Notion visible with --all');
  assert.ok(all.includes('no powerful permissions or background items found'));
});

test('render: possibly-ai section appears with guess labeling', async () => {
  const out = await renderDemo();
  assert.match(out, /Possibly AI \(guessed/);
  assert.match(out, /guessed: name contains "gpt"/);
});

test('render: no ANSI codes when color disabled', async () => {
  const out = await renderDemo();
  assert.ok(!out.includes(''), 'no escape character in plain output');
});

test('render: colorizer emits ANSI when enabled', async () => {
  const { scan } = await loadFixture(join(fixtures, 'demo'));
  const audit = analyze(scan);
  const out = renderAudit(audit, { color: makeColorizer(true), fdaNotice: false });
  assert.ok(out.includes('[31m'), 'red present');
  assert.ok(out.includes('[33m'), 'yellow present');
});

test('render: fda notice includes the exact fix path', async () => {
  const { scan } = await loadFixture(join(fixtures, 'fda-denied'));
  const audit = analyze(scan);
  const out = renderAudit(audit, { color: makeColorizer(false), fdaNotice: true });
  assert.match(out, /System Settings > Privacy & Security > Full Disk Access > enable your terminal app, then rerun/);
  assert.match(out, /Full Disk Access: no/);
});

test('render: always ends with the read-only line', async () => {
  const out = await renderDemo();
  assert.match(out, /Read-only\. Nothing left this Mac\./);
});

test('render: summary counts appear', async () => {
  const out = await renderDemo();
  assert.match(out, /Summary: 2 can read all your files, 2 can see your screen, 3 can control input/);
});

test('render: no em dashes or en dashes anywhere', async () => {
  const out = await renderDemo({ all: true, fdaNotice: true });
  assert.ok(!out.includes('\u2014'), 'no em dash');
  assert.ok(!out.includes('\u2013'), 'no en dash');
});
