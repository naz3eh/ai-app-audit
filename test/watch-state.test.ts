import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Watcher } from '../src/watch/state.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';

const HOME = '/Users/x';

function makeWatcher(overrides: Partial<Parameters<typeof Watcher.prototype.tick>[0]> extends never ? object : object = {}) {
  const events = new EventLog();
  const notifier = new Notifier(false);
  const watcher = new Watcher({
    home: HOME,
    events,
    notifier,
    resolveNames: false,
    lookupServices: () => ['screen recording', 'full disk access'],
    lookupAppInfo: () => ({ bundleId: 'com.mitchellh.ghostty', name: 'Ghostty' }),
    ...overrides,
  });
  return { watcher, events, notifier };
}

const PS_NO_AGENT = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
`;

const PS_AGENT = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  900     1     0   02:00:00 /Applications/Ghostty.app/Contents/MacOS/ghostty /Applications/Ghostty.app/Contents/MacOS/ghostty
  950   900     0   01:00:00 -zsh              -zsh
  990   950     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
`;

function lsofFiles(entries: string): string {
  return entries;
}

function tickOpts(ps: string, files: string, net: string, now: number) {
  return { psOutput: ps, lsofFilesOutput: files, lsofNetOutput: net, now };
}

test('an agent card appears when a matching process shows up', () => {
  const { watcher, events } = makeWatcher();
  watcher.tick(tickOpts(PS_AGENT, `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/truck-sim\n`, '', 1000));
  const cards = watcher.agentCards();
  assert.equal(cards.length, 1);
  assert.equal(cards[0]?.name, 'Claude Code');
  assert.equal(cards[0]?.projectRoot, `${HOME}/code/truck-sim`);
  assert.equal(cards[0]?.host.name, 'Ghostty');
  assert.ok(events.all().some((e) => e.text.includes('started')));
});

test('host permissions come from the injected TCC lookup', () => {
  const { watcher } = makeWatcher();
  watcher.tick(tickOpts(PS_AGENT, '', '', 1000));
  const card = watcher.agentCards()[0];
  assert.ok(card?.host.services.includes('screen recording'));
});

test('file events fire once per open and again after close and reopen', () => {
  const { watcher, events } = makeWatcher();
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn${HOME}/code/x/a.ts\n`;
  watcher.tick(tickOpts(PS_AGENT, open, '', 1000));
  watcher.tick(tickOpts(PS_AGENT, open, '', 2000));
  const opens = events.all().filter((e) => e.kind === 'file' && e.path?.endsWith('a.ts'));
  assert.equal(opens.length, 1, 'steady state must not re-emit');

  // file closes: no longer in lsof output
  watcher.tick(tickOpts(PS_AGENT, `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\n`, '', 3000));
  // reopens after the suppression window
  watcher.tick(tickOpts(PS_AGENT, open, '', 30000));
  const opensAfter = events.all().filter((e) => e.kind === 'file' && e.path?.endsWith('a.ts'));
  assert.equal(opensAfter.length, 2, 'reopen after close must emit again');
});

test('rapid open-close cycles inside the suppression window emit once', () => {
  const { watcher, events } = makeWatcher();
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn${HOME}/code/x/a.ts\n`;
  const closed = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\n`;
  watcher.tick(tickOpts(PS_AGENT, open, '', 1000));
  watcher.tick(tickOpts(PS_AGENT, closed, '', 1500));
  watcher.tick(tickOpts(PS_AGENT, open, '', 2000));
  watcher.tick(tickOpts(PS_AGENT, closed, '', 2500));
  watcher.tick(tickOpts(PS_AGENT, open, '', 3000));
  const opens = events.all().filter((e) => e.kind === 'file' && e.path?.endsWith('a.ts'));
  assert.equal(opens.length, 1);
});

test('secret files produce red events and personal files yellow', () => {
  const { watcher, events } = makeWatcher();
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn${HOME}/.ssh/config\nf4\ntREG\nn${HOME}/Documents/notes.md\n`;
  watcher.tick(tickOpts(PS_AGENT, open, '', 1000));
  const secret = events.all().find((e) => e.path?.endsWith('.ssh/config'));
  const personal = events.all().find((e) => e.path?.endsWith('notes.md'));
  assert.equal(secret?.severity, 'red');
  assert.equal(personal?.severity, 'yellow');
});

test('cwd rows never emit file events', () => {
  const { watcher, events } = makeWatcher();
  watcher.tick(tickOpts(PS_AGENT, `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/Documents\n`, '', 1000));
  const fileEvents = events.all().filter((e) => e.kind === 'file');
  assert.equal(fileEvents.length, 0);
});

test('network connections aggregate by host:port and emit once', () => {
  const { watcher, events } = makeWatcher();
  const net = `p990\ncclaude\nn192.168.1.1:5000->160.79.104.10:443\nn192.168.1.1:5001->160.79.104.10:443\n`;
  watcher.tick(tickOpts(PS_AGENT, '', net, 1000));
  watcher.tick(tickOpts(PS_AGENT, '', net, 2000));
  const netEvents = events.all().filter((e) => e.kind === 'network');
  assert.equal(netEvents.length, 1);
  const card = watcher.agentCards()[0];
  assert.equal(card?.connections.length, 1);
  assert.equal(card?.connections[0]?.sockets, 2);
});

test('the receipt is produced when the agent exits', () => {
  const { watcher, events } = makeWatcher();
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/truck-sim\nf3\ntREG\nn${HOME}/code/truck-sim/a.ts\nf4\ntREG\nn${HOME}/.ssh/config\n`;
  watcher.tick(tickOpts(PS_AGENT, open, '', 1000));
  watcher.tick(tickOpts(PS_NO_AGENT, '', '', 61000 + 1000 * 60 * 13));
  const card = watcher.agentCards()[0];
  assert.ok(card?.exited);
  assert.ok(card?.receipt);
  assert.match(card?.receipt ?? '', /In 14 minutes/);
  assert.match(card?.receipt ?? '', /1 file in truck-sim/);
  assert.match(card?.receipt ?? '', /1 file outside it \(~\/\.ssh\/config\)/);
  assert.match(card?.receipt ?? '', /connected to 0 hosts/);
  const finish = events.all().find((e) => e.text.includes('finished'));
  assert.ok(finish);
});

test('noise files never produce events', () => {
  const { watcher, events } = makeWatcher();
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn/usr/lib/dyld\nf4\ntREG\nn/System/Library/x.dylib\nf5\ntREG\nn${HOME}/.claude/settings.json\nf6\ntREG\nn/etc/passwd\n`;
  watcher.tick(tickOpts(PS_AGENT, open, '', 1000));
  const fileEvents = events.all().filter((e) => e.kind === 'file');
  assert.equal(fileEvents.length, 0);
});

test('child processes of the agent are attributed to the same card', () => {
  const psTree = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  990     1     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
  991   990     0   00:00:29 node              node server.js
`;
  const { watcher, events } = makeWatcher();
  const open = `p991\ncnode\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn${HOME}/.ssh/config\n`;
  watcher.tick(tickOpts(psTree, open, '', 1000));
  const secret = events.all().find((e) => e.kind === 'file' && e.severity === 'red');
  assert.ok(secret);
  assert.equal(secret.processName, 'node');
  assert.equal(secret.agentName, 'Claude Code');
});

test('events are capped in a ring buffer', () => {
  const events = new EventLog();
  for (let i = 0; i < 2100; i += 1) {
    events.push({
      time: i,
      agentKey: 'k',
      agentName: 'a',
      rootPid: 1,
      processName: 'p',
      pid: 1,
      kind: 'file',
      severity: 'green',
      text: 'x',
    });
  }
  assert.equal(events.count(), 2000);
  assert.equal(events.all()[0]?.time, 100);
});
