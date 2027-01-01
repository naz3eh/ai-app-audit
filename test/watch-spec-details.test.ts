import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Watcher } from '../src/watch/state.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';
import { agentCounts, renderMainView, makeColors, type FrameState } from '../src/watch/tui.js';
import { permissionsUnknownLine } from '../src/watch/sentences.js';
import { scanTerminalRows } from '../src/watch/watch.js';

const HOME = '/Users/x';
const PS_AGENT = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  900     1     0   02:00:00 /Applications/Ghostty.app/Contents/MacOS/ghostty /Applications/Ghostty.app/Contents/MacOS/ghostty
  990   900     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
`;

function makeWatcher(permissionsUnknown: boolean) {
  const events = new EventLog();
  const watcher = new Watcher({
    home: HOME,
    events,
    notifier: new Notifier(false),
    resolveNames: false,
    lookupServices: () => [],
    lookupAppInfo: () => null,
    permissionsUnknown: () => permissionsUnknown,
  });
  return { watcher, events };
}

test('unreadable TCC produces the permissions unknown line, never none', () => {
  const { watcher } = makeWatcher(true);
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: '', lsofNetOutput: '', now: 1000 });
  const card = watcher.agentCards()[0];
  assert.ok(card?.host.permissionsUnknown);
  assert.equal(permissionsUnknownLine(), 'Permissions unknown (grant Full Disk Access to see them)');
});

test('readable TCC with no grants means no unknown flag', () => {
  const { watcher } = makeWatcher(false);
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: '', lsofNetOutput: '', now: 1000 });
  const card = watcher.agentCards()[0];
  assert.equal(card?.host.permissionsUnknown, false);
});

test('executable text rows never emit file events', () => {
  const { watcher, events } = makeWatcher(false);
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nftxt\ntREG\nn${HOME}/.local/bin/claude\nfmem\ntREG\nn${HOME}/lib/foo.dylib\n`;
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: open, lsofNetOutput: '', now: 1000 });
  const fileEvents = events.all().filter((e) => e.kind === 'file');
  assert.equal(fileEvents.length, 0);
});

test('open directories are tracked but cwd rows never emit', () => {
  const { watcher, events } = makeWatcher(false);
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf4\ntDIR\nn${HOME}/Documents\n`;
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: open, lsofNetOutput: '', now: 1000 });
  const fileEvents = events.all().filter((e) => e.kind === 'file');
  assert.equal(fileEvents.length, 1, 'the Documents directory open emits once');
  assert.equal(fileEvents[0]?.severity, 'yellow');
  assert.ok(!fileEvents.some((e) => e.path?.endsWith('code/x')), 'cwd never emits');
});

test('red events stamp lastRedAt on the card', () => {
  const { watcher } = makeWatcher(false);
  const open = `p990\ncclaude\nfcwd\ntDIR\nn${HOME}/code/x\nf3\ntREG\nn${HOME}/.ssh/config\n`;
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: open, lsofNetOutput: '', now: 5000 });
  const card = watcher.agentCards()[0];
  assert.equal(card?.lastRedAt, 5000);
});

test('agentCounts counts active and outside-project agents', () => {
  const cards = [
    { exited: false, openFiles: [{ pathClass: 'project' as const }] },
    { exited: false, openFiles: [{ pathClass: 'secret' as const }] },
    { exited: true, openFiles: [] },
  ];
  const counts = agentCounts(cards as never);
  assert.equal(counts.active, 2);
  assert.equal(counts.outside, 1);
});

function frameState(overrides: Partial<FrameState>): FrameState {
  return {
    cards: [],
    events: [],
    selected: 0,
    detailKey: null,
    paused: false,
    intervalMs: 1000,
    home: HOME,
    colors: makeColors(false),
    width: 100,
    height: 30,
    copiedFlash: false,
    resolveNames: true,
    fdaStatus: 'full disk access: yes',
    terminalRows: [],
    foldersFor: () => [],
    now: 1000,
    ...overrides,
  };
}

test('the top bar follows the spec format', () => {
  const lines = renderMainView(frameState({}));
  const text = lines.join('\n');
  assert.match(text, /ai-app-audit watch/);
  assert.match(text, /no agents running/);
  assert.match(text, /hostnames: on/);
  assert.match(text, /full disk access: yes/);
});

test('the top bar shows offline mode with --no-resolve', () => {
  const lines = renderMainView(frameState({ resolveNames: false }));
  assert.match(lines.join('\n'), /hostnames: off \(offline\)/);
});

test('the empty state lists terminals with powerful permissions', () => {
  const lines = renderMainView(
    frameState({ terminalRows: [{ name: 'Ghostty', services: ['full disk access', 'screen recording'] }] }),
  );
  const text = lines.join('\n');
  assert.match(text, /Ghostty: full disk access, screen recording/);
  assert.match(text, /Start Claude Code, Codex, t3code or Cursor/);
});

test('scanTerminalRows only lists installed terminals with grants', () => {
  const rows = scanTerminalRows(
    (bundleId) => (bundleId === 'com.mitchellh.ghostty' ? ['full disk access'] : []),
    (path) => path === '/Applications/Ghostty.app' || path.includes('Terminal.app'),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.name, 'Ghostty');
});
