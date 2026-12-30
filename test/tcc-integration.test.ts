import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectTcc } from '../src/tcc.js';

const sqlite = '/usr/bin/sqlite3';
const hasSqlite = existsSync(sqlite);

function makeDb(dir: string, schema: 'auth_value' | 'allowed'): string {
  const dbDir = join(dir, 'Library', 'Application Support', 'com.apple.TCC');
  mkdirSync(dbDir, { recursive: true });
  const dbPath = join(dbDir, 'TCC.db');
  if (schema === 'auth_value') {
    execFileSync(sqlite, [dbPath, 'CREATE TABLE access (service TEXT, client TEXT, client_type INTEGER, auth_value INTEGER);']);
    execFileSync(sqlite, [
      dbPath,
      "INSERT INTO access VALUES ('kTCCServiceScreenCapture','com.openai.codex',0,2),('kTCCServiceMicrophone','com.granola.app',0,3),('kTCCServiceCamera','com.openai.codex',0,0);",
    ]);
  } else {
    execFileSync(sqlite, [dbPath, 'CREATE TABLE access (service TEXT, client TEXT, client_type INTEGER, allowed INTEGER);']);
    execFileSync(sqlite, [
      dbPath,
      "INSERT INTO access VALUES ('kTCCServiceAccessibility','com.raycast.macos',0,1),('kTCCServiceListenEvent','com.superduper.superwhisper',0,0);",
    ]);
  }
  return dbPath;
}

test('integration: reads a real sqlite db with auth_value schema', { skip: !hasSqlite }, async () => {
  const home = join(tmpdir(), `tcc-test-new-${process.pid}`);
  try {
    makeDb(home, 'auth_value');
    const result = await collectTcc({ home, skipTccutil: true });
    assert.equal(result.userDb.readable, true);
    assert.equal(result.userDb.schema, 'auth_value');

    const screenRow = result.rows.find((r) => r.client === 'com.openai.codex' && r.service === 'kTCCServiceScreenCapture');
    assert.equal(screenRow?.state, 'granted');
    const micRow = result.rows.find((r) => r.client === 'com.granola.app');
    assert.equal(micRow?.state, 'limited');
    const camRow = result.rows.find((r) => r.service === 'kTCCServiceCamera');
    assert.equal(camRow?.state, 'denied');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('integration: reads a real sqlite db with legacy allowed schema', { skip: !hasSqlite }, async () => {
  const home = join(tmpdir(), `tcc-test-old-${process.pid}`);
  try {
    makeDb(home, 'allowed');
    const result = await collectTcc({ home, skipTccutil: true });
    assert.equal(result.userDb.readable, true);
    assert.equal(result.userDb.schema, 'allowed');

    const a11y = result.rows.find((r) => r.client === 'com.raycast.macos');
    assert.equal(a11y?.state, 'granted');
    const listen = result.rows.find((r) => r.client === 'com.superduper.superwhisper');
    assert.equal(listen?.state, 'denied');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('integration: missing db is not readable but does not throw', { skip: !hasSqlite }, async () => {
  const home = join(tmpdir(), `tcc-test-missing-${process.pid}`);
  const result = await collectTcc({ home, skipTccutil: true });
  assert.equal(result.userDb.exists, false);
  assert.equal(result.userDb.readable, false);
  assert.equal(result.rows.length, 0);
});
