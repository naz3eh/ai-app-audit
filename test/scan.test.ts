import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInfoPlist, heuristicMatches } from '../src/scan-apps.js';
import { lookupKnownApp } from '../src/known-apps.js';

test('parseInfoPlist reads bundle id, display name and version', () => {
  const info = parseInfoPlist({
    CFBundleIdentifier: 'com.anthropic.claudefordesktop',
    CFBundleDisplayName: 'Claude',
    CFBundleName: 'Claude',
    CFBundleShortVersionString: '20.5529.0',
  });
  assert.equal(info.bundleId, 'com.anthropic.claudefordesktop');
  assert.equal(info.name, 'Claude');
  assert.equal(info.version, '20.5529.0');
});

test('parseInfoPlist falls back to CFBundleName when no display name', () => {
  const info = parseInfoPlist({
    CFBundleIdentifier: 'com.granola.app',
    CFBundleName: 'Granola',
  });
  assert.equal(info.name, 'Granola');
});

test('parseInfoPlist tolerates garbage input', () => {
  assert.deepEqual(parseInfoPlist(null), {});
  assert.deepEqual(parseInfoPlist('string'), {});
  assert.deepEqual(parseInfoPlist({}), {});
});

test('known table matches every documented bundle id', () => {
  assert.equal(lookupKnownApp('com.anthropic.claudefordesktop')?.tag, 'AI app');
  assert.equal(lookupKnownApp('com.openai.codex')?.name, 'ChatGPT / Codex');
  assert.equal(lookupKnownApp('dev.warp.Warp-Stable')?.tag, 'General app with AI features');
  assert.equal(lookupKnownApp('com.apple.Safari'), undefined);
});

test('heuristicMatches only matches whole tokens', () => {
  assert.ok(heuristicMatches('com.acme.gptpad', 'GPT Pad').some((r) => r.includes('gpt')));
  assert.deepEqual(heuristicMatches('com.acme.gptpad', 'Thepad'), []);
  assert.deepEqual(heuristicMatches('com.superduper.superwhisper', 'Superwhisper'), []);
  assert.ok(heuristicMatches('com.acme.llm.runner', 'x').some((r) => r.includes('llm')));
  assert.ok(heuristicMatches('com.acme.x', 'My AI Helper').some((r) => r.includes('ai')));
  assert.deepEqual(heuristicMatches('com.example.plain', 'Plain'), []);
});

test('heuristicMatches does not match inside larger words', () => {
  assert.deepEqual(heuristicMatches('com.example.copilotx', 'copilotx'), []);
  assert.deepEqual(heuristicMatches('com.example.again', 'again'), []);
});
