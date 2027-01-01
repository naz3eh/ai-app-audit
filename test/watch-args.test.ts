import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWatchArgs } from '../src/watch/watch.js';

test('defaults match the spec', () => {
  const { opts, error } = parseWatchArgs([]);
  assert.equal(error, undefined);
  assert.equal(opts.intervalMs, 1000);
  assert.equal(opts.port, 4170);
  assert.equal(opts.ui, false);
  assert.equal(opts.openBrowser, true);
  assert.equal(opts.notify, true);
  assert.equal(opts.resolveNames, true);
  assert.equal(opts.json, false);
});

test('interval below 500ms is rejected', () => {
  const { error } = parseWatchArgs(['--interval', '100']);
  assert.match(error ?? '', /500/);
});

test('interval parses valid values', () => {
  const { opts, error } = parseWatchArgs(['--interval', '2000']);
  assert.equal(error, undefined);
  assert.equal(opts.intervalMs, 2000);
});

test('port validation', () => {
  assert.ok(parseWatchArgs(['--port', 'abc']).error);
  assert.ok(parseWatchArgs(['--port', '99999']).error);
  assert.equal(parseWatchArgs(['--port', '5000']).opts.port, 5000);
});

test('boolean flags', () => {
  const { opts } = parseWatchArgs(['--ui', '--no-open', '--no-notify', '--no-resolve', '--json']);
  assert.ok(opts.ui);
  assert.ok(!opts.openBrowser);
  assert.ok(!opts.notify);
  assert.ok(!opts.resolveNames);
  assert.ok(opts.json);
});

test('unknown flags are rejected', () => {
  const { error } = parseWatchArgs(['--wat']);
  assert.match(error ?? '', /unknown flag/);
});

test('replay dir parses', () => {
  const { opts } = parseWatchArgs(['--replay', '/tmp/x']);
  assert.equal(opts.replayDir, '/tmp/x');
});
