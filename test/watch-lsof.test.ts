import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLsofFiles, parseLsofNet } from '../src/watch/lsof.js';

const FILES = `p990
cclaude
fcwd
tDIR
n/Users/x/code/truck-sim
ftxt
tREG
n/Users/x/.local/bin/claude
f3
tREG
n/Users/x/code/truck-sim/src/main.ts
f4
tVREG
n/Users/x/.ssh/config
p991
cnode
fcwd
tDIR
n/Users/x/code/truck-sim
f5u
tCHR
n/dev/null
`;

test('parseLsofFiles parses pid, fd, type and path', () => {
  const entries = parseLsofFiles(FILES);
  const mainTs = entries.find((e) => e.path.endsWith('main.ts'));
  assert.ok(mainTs);
  assert.equal(mainTs.pid, 990);
  assert.equal(mainTs.fd, '3');
  assert.equal(mainTs.type, 'REG');
  assert.equal(mainTs.command, 'claude');
});

test('parseLsofFiles tracks cwd rows', () => {
  const entries = parseLsofFiles(FILES);
  const cwd = entries.find((e) => e.fd === 'cwd' && e.pid === 990);
  assert.ok(cwd);
  assert.equal(cwd.path, '/Users/x/code/truck-sim');
});

test('parseLsofFiles handles vnode types and chr devices', () => {
  const entries = parseLsofFiles(FILES);
  const secret = entries.find((e) => e.path === '/Users/x/.ssh/config');
  assert.ok(secret);
  assert.equal(secret.type, 'VREG');
  const devNull = entries.find((e) => e.path === '/dev/null');
  assert.ok(devNull);
  assert.equal(devNull.type, 'CHR');
});

test('parseLsofFiles handles empty output', () => {
  assert.deepEqual(parseLsofFiles(''), []);
});

const NET = `p990
cclaude
n192.168.1.10:51234->160.79.104.10:443
TST=ESTABLISHED
n192.168.1.10:51235->[2606:4700::6812:1a2b]:443
p991
cnode
n10.0.0.5:6000->172.16.5.5:8080
n192.168.1.10:53000->*:5500
`;

test('parseLsofNet parses remote endpoints', () => {
  const entries = parseLsofNet(NET);
  const first = entries.find((e) => e.pid === 990 && e.remoteHost === '160.79.104.10');
  assert.ok(first);
  assert.equal(first.remotePort, 443);
});

test('parseLsofNet handles ipv6 endpoints', () => {
  const entries = parseLsofNet(NET);
  const v6 = entries.find((e) => e.remoteHost.includes('2606'));
  assert.ok(v6);
  assert.equal(v6.remotePort, 443);
});

test('parseLsofNet skips listeners without remote endpoints', () => {
  const entries = parseLsofNet(NET);
  const star = entries.find((e) => e.remoteHost === '*');
  assert.equal(star, undefined);
});
