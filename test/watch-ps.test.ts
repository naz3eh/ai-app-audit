import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePs, buildTree, descendantsOf, ancestorsOf, appBundlePath, parseEtimeSeconds } from '../src/watch/ps.js';

const SAMPLE = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  900     1     0   02:00:00 /Applications/Ghostty.app/Contents/MacOS/ghostty /Applications/Ghostty.app/Contents/MacOS/ghostty
  950   900     0   01:00:00 -zsh              -zsh
  990   950     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
  991   990     0   00:00:29 node              node /Users/x/.claude/mcp/server.js
  992   991     0   00:00:10 /bin/bash         /bin/bash -c ls -la
`;

test('parsePs parses pid, ppid, uid, etime and full args', () => {
  const procs = parsePs(SAMPLE);
  assert.equal(procs.length, 6);
  const claude = procs.find((p) => p.pid === 990);
  assert.ok(claude);
  assert.equal(claude.ppid, 950);
  assert.equal(claude.uid, 0);
  assert.equal(claude.args, '/Users/x/.local/bin/claude');
  assert.equal(claude.basename, 'claude');
});

test('parsePs derives basename from argv[0] not comm', () => {
  const procs = parsePs(SAMPLE);
  const node = procs.find((p) => p.pid === 991);
  assert.ok(node);
  assert.equal(node.basename, 'node');
});

test('parsePs skips blank and malformed lines', () => {
  const procs = parsePs('\n\nnot a process line\n  abc def\n');
  assert.equal(procs.length, 0);
});

test('parseEtimeSeconds handles all formats', () => {
  assert.equal(parseEtimeSeconds('00:30'), 30);
  assert.equal(parseEtimeSeconds('02:15:30'), 2 * 3600 + 15 * 60 + 30);
  assert.equal(parseEtimeSeconds('01-09:33:14'), 86400 + 9 * 3600 + 33 * 60 + 14);
});

test('buildTree and descendantsOf walk the process hierarchy', () => {
  const procs = parsePs(SAMPLE);
  const children = buildTree(procs);
  const desc = descendantsOf(990, children);
  assert.deepEqual(desc.map((p) => p.pid).sort(), [991, 992]);
});

test('ancestorsOf walks toward init', () => {
  const procs = parsePs(SAMPLE);
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const ancestors = ancestorsOf(990, byPid);
  assert.deepEqual(ancestors.map((p) => p.pid), [950, 900, 1].slice(0, 2));
});

test('appBundlePath finds .app bundles even with spaces in the name', () => {
  assert.equal(
    appBundlePath('/Applications/Ghostty.app/Contents/MacOS/ghostty'),
    '/Applications/Ghostty.app',
  );
  assert.equal(
    appBundlePath('/Applications/Visual Studio Code.app/Contents/MacOS/Electron --type=renderer'),
    '/Applications/Visual Studio Code.app',
  );
  assert.equal(appBundlePath('/usr/bin/node script.js'), null);
});
