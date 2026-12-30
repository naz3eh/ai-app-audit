import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attributeClient, isSharedInfrastructure } from '../src/attribute.js';
import type { InstalledApp } from '../src/types.js';

function app(bundleId: string, name?: string): InstalledApp {
  const displayName = name ?? bundleId;
  return {
    name: displayName,
    bundleId,
    path: `/Applications/${displayName}.app`,
    heuristic: false,
    heuristicReasons: [],
    helpers: [],
  };
}

test('exact bundle id match wins', () => {
  const apps = [app('com.openai.codex', 'ChatGPT')];
  assert.equal(attributeClient('com.openai.codex', 0, apps)?.bundleId, 'com.openai.codex');
});

test('helper rows attribute through longest bundle id prefix', () => {
  const apps = [app('com.anthropic.claudefordesktop', 'Claude')];
  assert.equal(
    attributeClient('com.anthropic.claudefordesktop.helper', 0, apps)?.bundleId,
    'com.anthropic.claudefordesktop',
  );
});

test('vendor prefix attributes sibling helper ids', () => {
  const apps = [app('com.openai.codex', 'ChatGPT')];
  assert.equal(attributeClient('com.openai.voicehelper', 0, apps)?.bundleId, 'com.openai.codex');
});

test('vendor prefix is ambiguous when two apps share the vendor', () => {
  const apps = [app('com.openai.codex', 'ChatGPT'), app('com.openai.chat', 'ChatGPT Classic')];
  assert.equal(attributeClient('com.openai.sharedhelper', 0, apps), null);
  assert.equal(attributeClient('com.openai.codex.helper', 0, apps)?.bundleId, 'com.openai.codex');
});

test('generic electron vendor never vendor-matches', () => {
  const apps = [app('com.electron.ollama', 'Ollama')];
  assert.equal(attributeClient('com.electron.someotherapp', 0, apps), null);
  assert.equal(attributeClient('com.electron.ollama.helper', 0, apps)?.bundleId, 'com.electron.ollama');
});

test('path rows attribute by location inside the app bundle', () => {
  const apps = [app('com.granola.app', 'Granola')];
  assert.equal(
    attributeClient('/Applications/Granola.app/Contents/MacOS/Granola', 1, apps)?.bundleId,
    'com.granola.app',
  );
  assert.equal(attributeClient('/Applications/Other.app/Contents/MacOS/Other', 1, apps), null);
});

test('shared updater infrastructure never attributes', () => {
  const apps = [app('com.google.antigravity', 'Antigravity'), app('com.microsoft.m365copilot', 'Copilot')];
  assert.equal(attributeClient('com.google.keystone.agent', 0, apps), null);
  assert.equal(attributeClient('com.google.GoogleUpdater.wake', 0, apps), null);
  assert.equal(attributeClient('com.microsoft.autoupdate2', 0, apps), null);
  assert.ok(isSharedInfrastructure('com.google.keystone.agent'));
});

test('unrelated clients do not attribute', () => {
  const apps = [app('com.openai.codex', 'ChatGPT')];
  assert.equal(attributeClient('com.spotify.client', 0, apps), null);
  assert.equal(attributeClient('com.apple.Safari', 0, apps), null);
});
