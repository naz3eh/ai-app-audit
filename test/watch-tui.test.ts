import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Tui, makeColors, renderMainView, stripAnsi, type FrameState } from '../src/watch/tui.js';
import { Watcher, type AgentCard } from '../src/watch/state.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';

class FakeStream extends EventEmitter {
  written: string[] = [];
  columns = 100;
  rows = 30;
  isTTY = true;
  rawMode = false;
  write(s: string): boolean {
    this.written.push(s);
    return true;
  }
  setRawMode(mode: boolean): void {
    this.rawMode = mode;
  }
  resume(): void {
    return undefined;
  }
  pause(): void {
    return undefined;
  }
  output(): string {
    return this.written.join('');
  }
}

function makeDeps(input: FakeStream, output: FakeStream) {
  const events = new EventLog();
  const watcher = new Watcher({
    home: '/Users/x',
    events,
    notifier: new Notifier(false),
    resolveNames: false,
    lookupAppInfo: () => null,
  });
  let quit = false;
  const tui = new Tui({
    watcher,
    events,
    intervalMs: 1000,
    home: '/Users/x',
    input: input as never,
    output: output as never,
    copyToClipboard: () => undefined,
    onQuit: () => {
      quit = true;
    },
    colorEnabled: false,
    resolveNames: true,
    fdaStatus: 'full disk access: yes',
    terminalRows: [],
  });
  return { tui, watcher, events, wasQuit: () => quit };
}



test('the terminal enters and restores the alternate screen', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui } = makeDeps(input, output);
  tui.enter();
  tui.restore();
  const written = output.output();
  assert.ok(written.includes('\u001b[?1049h'), 'enters the alternate screen');
  assert.ok(written.includes('\u001b[?1049l'), 'leaves the alternate screen');
  assert.ok(written.includes('\u001b[?25l'), 'hides the cursor');
  assert.ok(written.includes('\u001b[?25h'), 'shows the cursor again');
  const leave = written.lastIndexOf('\u001b[?1049l');
  const show = written.lastIndexOf('\u001b[?25h');
  assert.ok(leave > 0 && show > 0);
});

test('raw mode is enabled on enter and disabled on restore', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui } = makeDeps(input, output);
  tui.enter();
  assert.equal(input.rawMode, true);
  tui.restore();
  assert.equal(input.rawMode, false);
});

test('restore is idempotent', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui } = makeDeps(input, output);
  tui.enter();
  tui.restore();
  const count = output.output().split('\u001b[?1049l').length;
  tui.restore();
  assert.equal(output.output().split('\u001b[?1049l').length, count);
});

test('the empty state explains what to do', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui } = makeDeps(input, output);
  tui.enter();
  const frame = stripAnsi(output.output());
  assert.match(frame, /No agents running/);
  assert.match(frame, /Claude Code, Codex/);
  tui.restore();
});

test('q quits and restores the terminal', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui, wasQuit } = makeDeps(input, output);
  tui.enter();
  input.emit('keypress', 'q', { name: 'q' });
  assert.ok(wasQuit());
  assert.ok(!tui.isActive());
});

test('key hints appear in the bottom bar', () => {
  const input = new FakeStream();
  const output = new FakeStream();
  const { tui } = makeDeps(input, output);
  tui.enter();
  const frame = stripAnsi(output.output());
  assert.match(frame, /enter details/);
  assert.match(frame, /p pause/);
  assert.match(frame, /c copy receipt/);
  assert.match(frame, /q quit/);
  tui.restore();
});

test('renderMainView shows a live agent block with the spec fields', () => {
  const events = new EventLog();
  const colors = makeColors(false);
  const card: AgentCard = {
    key: 'k1',
    name: 'Codex',
    rootPid: 100,
    rootArgs: '/usr/local/bin/codex',
    firstSeen: 1000,
    lastSeen: 2000,
    exited: false,
    exitTime: 0,
    pids: [100],
    processes: [{ pid: 100, ppid: 1, basename: 'codex', args: '/usr/local/bin/codex' }],
    projectRoot: '/Users/x/code/truck-sim',
    host: { appPath: '/Applications/Ghostty.app', bundleId: 'com.mitchellh.ghostty', name: 'Ghostty', services: ['screen recording'], permissionsUnknown: false },
    openFiles: [
      { path: '/Users/x/code/truck-sim/a.ts', pathClass: 'project', pid: 100, processName: 'codex' },
    ],
    connections: [{ host: '1.2.3.4', port: 443, resolved: null, firstSeen: 1000, lastSeen: 1000, sockets: 1, open: true, pids: [100] }],
    verified: true,
    note: '',
    receipt: null,
    lastRedAt: 0,
  };
  events.push({
    time: 1000, agentKey: 'k1', agentName: 'Codex', rootPid: 100, processName: 'codex', pid: 100,
    kind: 'file', severity: 'green', text: 'codex opened a file in the project',
  });
  const state: FrameState = {
    cards: [card],
    events: events.all(),
    selected: 0,
    detailKey: null,
    paused: false,
    intervalMs: 1000,
    home: '/Users/x',
    colors,
    width: 100,
    height: 30,
    copiedFlash: false,
    resolveNames: true,
    fdaStatus: 'full disk access: yes',
    terminalRows: [],
    foldersFor: () => [],
    now: 2000,
  };
  const lines = renderMainView(state);
  const text = lines.join('\n');
  assert.match(text, /CODEX - reading 1 file and talking to 1 host/);
  assert.match(text, /~\/code\/truck-sim, running in Ghostty/);
  assert.match(text, /Can also see your screen/);
  assert.match(text, /green.*codex opened a file in the project/);
});
