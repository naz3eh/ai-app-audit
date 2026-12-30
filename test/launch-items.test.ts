import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLaunchPlist } from '../src/launch-items.js';

test('parseLaunchPlist reads label, program, flags', () => {
  const item = parseLaunchPlist(
    {
      Label: 'com.anthropic.claudefordesktop.login',
      ProgramArguments: ['/Applications/Claude.app/Contents/MacOS/Helper', '--quiet'],
      RunAtLoad: true,
      KeepAlive: false,
    },
    '~/Library/LaunchAgents/com.anthropic.claudefordesktop.login.plist',
    'user-agent',
  );
  assert.ok(item);
  assert.equal(item.label, 'com.anthropic.claudefordesktop.login');
  assert.equal(item.program, '/Applications/Claude.app/Contents/MacOS/Helper');
  assert.equal(item.runAtLoad, true);
  assert.equal(item.keepAlive, false);
  assert.equal(item.domain, 'user-agent');
});

test('parseLaunchPlist prefers Program over ProgramArguments', () => {
  const item = parseLaunchPlist(
    { Label: 'x.y', Program: '/bin/echo', ProgramArguments: ['/bin/other'] },
    '/Library/LaunchDaemons/x.plist',
    'system-daemon',
  );
  assert.equal(item?.program, '/bin/echo');
});

test('parseLaunchPlist treats KeepAlive dictionaries as alive', () => {
  const item = parseLaunchPlist(
    { Label: 'x.y', Program: '/bin/echo', KeepAlive: { SuccessfulExit: false } },
    '/Library/LaunchAgents/x.plist',
    'system-agent',
  );
  assert.equal(item?.keepAlive, true);
});

test('parseLaunchPlist rejects missing label or garbage', () => {
  assert.equal(parseLaunchPlist({ Program: '/bin/x' }, 'p', 'user-agent'), null);
  assert.equal(parseLaunchPlist(null, 'p', 'user-agent'), null);
  assert.equal(parseLaunchPlist([], 'p', 'user-agent'), null);
});
