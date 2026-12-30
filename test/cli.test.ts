import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const cli = join(root, 'build', 'src', 'cli.js');
const fixtures = join(root, 'test', 'fixtures');

function runCli(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], { timeout: 15000 }, (error, stdout, stderr) => {
      const code = error && typeof error.code === 'number' ? error.code : 0;
      resolve({ stdout, stderr, code });
    });
  });
}

test('cli: fixture mode renders the demo end to end', async () => {
  const { stdout, code } = await runCli(['--fixture', join(fixtures, 'demo'), '--no-color']);
  assert.equal(code, 0);
  assert.match(stdout, /8 AI apps found/);
  assert.match(stdout, /can see everything on your screen/);
  assert.match(stdout, /Read-only\. Nothing left this Mac\./);
  assert.ok(!stdout.includes(''), 'no ANSI codes when piped');
});

test('cli: fixture mode with json flag prints parseable json', async () => {
  const { stdout, code } = await runCli(['--fixture', join(fixtures, 'demo'), '--json']);
  assert.equal(code, 0);
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.apps.length, 8);
});

test('cli: fda-denied fixture shows the notice and unknown states', async () => {
  const { stdout } = await runCli(['--fixture', join(fixtures, 'fda-denied'), '--no-color', '--all']);
  assert.match(stdout, /Full Disk Access is off for this terminal/);
  assert.match(stdout, /enable your terminal app, then rerun/);
  const json = await runCli(['--fixture', join(fixtures, 'fda-denied'), '--json']);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.apps[0].permissions.screenRecording, 'unknown');
});

test('cli: help and version exit cleanly', async () => {
  const help = await runCli(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /--json/);
  const version = await runCli(['--version']);
  assert.equal(version.code, 0);
  assert.match(version.stdout, /ai-app-audit \d+\.\d+\.\d+/);
});
