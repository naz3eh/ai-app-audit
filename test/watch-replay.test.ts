import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReplaySnapshotSource } from '../src/watch/replay.js';
import { Watcher } from '../src/watch/state.js';
import { WatchLoop } from '../src/watch/loop.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(here, '..', '..', 'test', 'fixtures', 'replay-claude');

test('replay source reads tick files in order and stays on the last tick', async () => {
  const source = new ReplaySnapshotSource(fixtureDir);
  assert.equal(source.tickCount(), 4);
  const first = await source.ps();
  assert.ok(!first.includes('claude'), 'first tick has no agent');
  const second = await source.ps();
  assert.ok(second.includes('claude'), 'second tick has the agent');
  await source.ps();
  await source.ps();
  const fifth = await source.ps();
  assert.ok(!fifth.includes('claude'), 'after the recording ends the last tick repeats');
});

test('the full pipeline runs end to end on recorded snapshots', async () => {
  const events = new EventLog();
  const watcher = new Watcher({
    home: '/Users/x',
    events,
    notifier: new Notifier(false),
    resolveNames: false,
    lookupServices: () => [],
    lookupAppInfo: () => ({ bundleId: 'com.mitchellh.ghostty', name: 'Ghostty' }),
  });
  const source = new ReplaySnapshotSource(fixtureDir);
  const loop = new WatchLoop(source, watcher, 100000);

  for (let i = 0; i < 5; i += 1) {
    await loop.tickOnce();
  }
  loop.stop();

  const all = events.all();
  const kinds = all.map((e) => `${e.kind}:${e.severity}`);
  assert.ok(kinds.includes('lifecycle:green'), 'agent start');
  assert.ok(all.some((e) => e.kind === 'file' && e.severity === 'green'), 'project file');
  assert.ok(all.some((e) => e.kind === 'file' && e.severity === 'yellow'), 'personal file');
  assert.ok(all.some((e) => e.kind === 'file' && e.severity === 'red'), 'secret file');
  assert.ok(all.some((e) => e.kind === 'network'), 'network connection');
  const finish = all.find((e) => e.text.includes('finished'));
  assert.ok(finish, 'agent exit produces a receipt');
  assert.match(finish?.text ?? '', /truck-sim/);

  const cards = watcher.agentCards();
  assert.equal(cards.length, 1);
  assert.ok(cards[0]?.exited);
  assert.equal(cards[0]?.host.name, 'Ghostty');
  assert.equal(cards[0]?.projectRoot, '/Users/x/code/truck-sim');
});

test('lsof ticks align with their ps tick even when a tick skips lsof', async () => {
  const source = new ReplaySnapshotSource(fixtureDir);
  const ps1 = await source.ps();
  const files1 = await source.lsofFiles([]);
  assert.ok(!ps1.includes('claude'));
  assert.equal(files1, '', 'tick 0 has empty lsof');
  const ps2 = await source.ps();
  const files2 = await source.lsofFiles([990]);
  assert.ok(ps2.includes('claude'));
  assert.ok(files2.includes('truck-sim'), 'tick 1 lsof matches tick 1 ps');
});
