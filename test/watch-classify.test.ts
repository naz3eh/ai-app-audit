import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPath, isIgnoredNoise, type ClassifyContext } from '../src/watch/classify.js';

const home = '/Users/x';
const ctx: ClassifyContext = {
  home,
  projectRoot: `${home}/code/truck-sim`,
  agentInstallDirs: ['~/.claude'],
  hostAppPath: '/Applications/Ghostty.app',
};

test('a file in the project is green territory', () => {
  assert.equal(classifyPath(`${home}/code/truck-sim/src/main.ts`, ctx), 'project');
  assert.equal(classifyPath(`${home}/code/truck-sim/node_modules/x/index.js`, ctx), 'project');
});

test('a repo inside ~/Documents still counts as project', () => {
  const docCtx: ClassifyContext = { ...ctx, projectRoot: `${home}/Documents/myrepo` };
  assert.equal(classifyPath(`${home}/Documents/myrepo/src/index.ts`, docCtx), 'project');
});

test('.env files are secret anywhere, even inside the project', () => {
  assert.equal(classifyPath(`${home}/code/truck-sim/.env`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/code/truck-sim/.env.local`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/Documents/random/.env.production`, ctx), 'secret');
});

test('well known secret locations are red', () => {
  assert.equal(classifyPath(`${home}/.ssh/config`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.ssh/id_ed25519`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.aws/credentials`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.gnupg/pubring.kbx`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.kube/config`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.config/gh/hosts.yml`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.docker/config.json`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.netrc`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/.npmrc`, ctx), 'secret');
});

test('browser profiles and keychains are red', () => {
  assert.equal(
    classifyPath(`${home}/Library/Application Support/Google/Chrome/Default/Cookies`, ctx),
    'secret',
  );
  assert.equal(
    classifyPath(`${home}/Library/Application Support/Arc/User Data/Default/History`, ctx),
    'secret',
  );
  assert.equal(classifyPath(`${home}/Library/Keychains/login.keychain-db`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/Library/Safari/History.db`, ctx), 'secret');
  assert.equal(classifyPath(`${home}/Library/Messages/chat.db`, ctx), 'secret');
});

test('personal zones are yellow', () => {
  assert.equal(classifyPath(`${home}/Documents/notes.md`, ctx), 'personal');
  assert.equal(classifyPath(`${home}/Desktop/screen.png`, ctx), 'personal');
  assert.equal(classifyPath(`${home}/Downloads/report.pdf`, ctx), 'personal');
  assert.equal(classifyPath(`${home}/Pictures/photo.jpg`, ctx), 'personal');
  assert.equal(classifyPath(`${home}/Library/Mobile Documents/com~apple~CloudDocs/file.txt`, ctx), 'personal');
  assert.equal(classifyPath(`${home}/some-random-file.txt`, ctx), 'personal');
});

test('system noise is ignored', () => {
  assert.equal(isIgnoredNoise('/System/Library/Frameworks/x.dylib', ctx), true);
  assert.equal(isIgnoredNoise('/usr/lib/dyld', ctx), true);
  assert.equal(isIgnoredNoise('/Library/Frameworks/Python.framework/x', ctx), true);
  assert.equal(isIgnoredNoise('/dev/null', ctx), true);
  assert.equal(isIgnoredNoise('/private/var/folders/xx/T/tmpfile', ctx), true);
  assert.equal(isIgnoredNoise('/usr/local/lib/libnode.dylib', ctx), true);
});

test('the agent install folder is ignored', () => {
  assert.equal(isIgnoredNoise(`${home}/.claude/settings.json`, ctx), true);
  assert.equal(isIgnoredNoise(`${home}/.claude`, ctx), true);
});

test('host app bundle contents are ignored', () => {
  assert.equal(isIgnoredNoise('/Applications/Ghostty.app/Contents/Resources/terminfo', ctx), true);
});

test('paths outside home and project are ignored territory', () => {
  assert.equal(classifyPath('/etc/passwd', ctx), 'ignored');
  assert.equal(classifyPath('/opt/homebrew/lib/libfoo.dylib', ctx), 'ignored');
});
