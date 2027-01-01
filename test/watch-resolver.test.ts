import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import { Watcher } from '../src/watch/state.js';
import { EventLog } from '../src/watch/events.js';
import { Notifier } from '../src/watch/notify.js';
import { isPrivateOrLocalIp } from '../src/watch/resolver.js';

const PS_AGENT = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  990     1     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
`;
const NET = `p990\ncclaude\nn192.168.1.1:5000->8.8.8.8:443\n`;

function tickWith(resolveNames: boolean) {
  const events = new EventLog();
  const watcher = new Watcher({
    home: '/Users/x',
    events,
    notifier: new Notifier(false),
    resolveNames,
    lookupAppInfo: () => null,
  });
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: '', lsofNetOutput: NET, now: 1000 });
}

test('--no-resolve never touches dns.reverse', () => {
  const spy = mock.method(dns, 'reverse', () => {
    throw new Error('dns.reverse must not be called');
  });
  tickWith(false);
  assert.equal(spy.mock.callCount(), 0);
  spy.mock.restore();
});

test('private addresses are never resolved even when resolution is on', () => {
  const spy = mock.method(dns, 'reverse', (ip: string, cb: (err: Error | null, names: string[]) => void) => {
    cb(null, ['example.com']);
  });
  const events = new EventLog();
  const watcher = new Watcher({
    home: '/Users/x',
    events,
    notifier: new Notifier(false),
    resolveNames: true,
    lookupAppInfo: () => null,
  });
  const net = `p990\ncclaude\nn192.168.1.1:5000->10.0.0.5:443\n`;
  watcher.tick({ psOutput: PS_AGENT, lsofFilesOutput: '', lsofNetOutput: net, now: 1000 });
  assert.equal(spy.mock.callCount(), 0);
  spy.mock.restore();
});

test('isPrivateOrLocalIp classifies addresses', () => {
  assert.ok(isPrivateOrLocalIp('127.0.0.1'));
  assert.ok(isPrivateOrLocalIp('::1'));
  assert.ok(isPrivateOrLocalIp('10.0.0.1'));
  assert.ok(isPrivateOrLocalIp('192.168.1.1'));
  assert.ok(isPrivateOrLocalIp('172.16.0.1'));
  assert.ok(isPrivateOrLocalIp('172.31.255.255'));
  assert.ok(!isPrivateOrLocalIp('8.8.8.8'));
  assert.ok(!isPrivateOrLocalIp('172.32.0.1'));
});
