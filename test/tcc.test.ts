import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAccessRows,
  detectSchema,
  normalizeAuthValue,
  normalizeAllowed,
  mergeTccRows,
  parseTccutilLines,
  parseTccutilState,
  tccutilUnsupported,
} from '../src/tcc.js';
import type { TccRow } from '../src/types.js';

test('detectSchema: auth_value schema', () => {
  assert.equal(detectSchema(['service', 'client', 'client_type', 'auth_value', 'auth_reason']), 'auth_value');
});

test('detectSchema: legacy allowed schema', () => {
  assert.equal(detectSchema(['service', 'client', 'client_type', 'allowed']), 'allowed');
});

test('detectSchema: unknown when neither present', () => {
  assert.equal(detectSchema(['service', 'client']), 'unknown');
});

test('normalizeAuthValue maps 0/2/3 per macOS semantics', () => {
  assert.equal(normalizeAuthValue(0), 'denied');
  assert.equal(normalizeAuthValue(2), 'granted');
  assert.equal(normalizeAuthValue(3), 'limited');
  assert.equal(normalizeAuthValue(1), 'denied');
  assert.equal(normalizeAuthValue('2'), 'granted');
  assert.equal(normalizeAuthValue(undefined), 'denied');
});

test('normalizeAllowed maps legacy boolean-ish column', () => {
  assert.equal(normalizeAllowed(1), 'granted');
  assert.equal(normalizeAllowed(0), 'denied');
  assert.equal(normalizeAllowed('1'), 'granted');
});

test('parseAccessRows with auth_value schema keeps tracked services only', () => {
  const rows = parseAccessRows(
    [
      { service: 'kTCCServiceScreenCapture', client: 'com.openai.codex', client_type: 0, auth_value: 2 },
      { service: 'kTCCServiceMicrophone', client: 'com.granola.app', client_type: 0, auth_value: 3 },
      { service: 'kTCCServicePhotos', client: 'com.openai.codex', client_type: 0, auth_value: 2 },
      { service: 'kTCCServiceCamera', auth_value: 2 },
    ],
    'auth_value',
    'user-db',
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    service: 'kTCCServiceScreenCapture',
    client: 'com.openai.codex',
    clientType: 0,
    state: 'granted',
    source: 'user-db',
  });
  assert.equal(rows[1]?.state, 'limited');
});

test('parseAccessRows with legacy allowed schema', () => {
  const rows = parseAccessRows(
    [
      { service: 'kTCCServiceAccessibility', client: 'com.raycast.macos', client_type: 0, allowed: 1 },
      { service: 'kTCCServiceAccessibility', client: 'com.openai.chat', client_type: 0, allowed: 0 },
    ],
    'allowed',
    'system-db',
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.state, 'granted');
  assert.equal(rows[1]?.state, 'denied');
});

test('parseAccessRows treats client_type 1 as path', () => {
  const rows = parseAccessRows(
    [{ service: 'kTCCServiceScreenCapture', client: '/Applications/X.app/Contents/MacOS/X', client_type: 1, auth_value: 2 }],
    'auth_value',
    'user-db',
  );
  assert.equal(rows[0]?.clientType, 1);
});

test('mergeTccRows dedupes and prefers the strongest state', () => {
  const base: TccRow = {
    service: 'kTCCServiceCamera',
    client: 'com.openai.codex',
    clientType: 0,
    state: 'denied',
    source: 'system-db',
  };
  const merged = mergeTccRows([base, { ...base, state: 'granted', source: 'tccutil' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.state, 'granted');
});

test('parseTccutilLines splits and trims', () => {
  assert.deepEqual(parseTccutilLines('Camera\nMicrophone\n\n'), ['Camera', 'Microphone']);
  assert.deepEqual(parseTccutilLines(''), []);
});

test('parseTccutilState prefers textual output then exit codes', () => {
  assert.equal(parseTccutilState('granted\n', 0), 'granted');
  assert.equal(parseTccutilState('denied\n', 1), 'denied');
  assert.equal(parseTccutilState('limited\n', 2), 'limited');
  assert.equal(parseTccutilState('', 0), 'granted');
  assert.equal(parseTccutilState('', 1), 'denied');
  assert.equal(parseTccutilState('', 2), 'limited');
  assert.equal(parseTccutilState('', 64), null);
});

test('tccutilUnsupported detects usage errors on old builds', () => {
  assert.equal(tccutilUnsupported({ stdout: '', stderr: 'tccutil: Usage: tccutil reset SERVICE [BUNDLE_ID]', code: 64 }), true);
  assert.equal(tccutilUnsupported({ stdout: '', stderr: '', code: 0 }), false);
  assert.equal(tccutilUnsupported({ stdout: '', stderr: '', code: 1 }), false);
});
