import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headline, eventText, receiptText, canAlsoLine, plural } from '../src/watch/sentences.js';

test('plural handles singular and plural', () => {
  assert.equal(plural(1, 'file'), '1 file');
  assert.equal(plural(3, 'file'), '3 files');
  assert.equal(plural(0, 'host'), '0 hosts');
});

test('headline matches the spec examples', () => {
  assert.equal(headline(3, 1, true), 'reading 3 files and talking to 1 host');
  assert.equal(headline(0, 0, true), 'idle, nothing sensitive open');
  assert.equal(headline(1, 0, true), 'reading 1 file');
  assert.equal(headline(0, 2, true), 'talking to 2 hosts');
});

test('project file events do not name the file', () => {
  assert.equal(eventText('file', 'project', 'node', '/Users/x/code/p/a.ts', '/Users/x'), 'node opened a file in the project');
});

test('personal events name the file and say why it matters', () => {
  assert.equal(
    eventText('file', 'personal', 'bash', '/Users/x/Documents/notes.md', '/Users/x'),
    'bash opened ~/Documents/notes.md, outside the project',
  );
});

test('secret events name the file in short home form', () => {
  assert.equal(
    eventText('file', 'secret', 'claude', '/Users/x/.ssh/config', '/Users/x'),
    'claude opened ~/.ssh/config',
  );
});

test('network events name the host', () => {
  assert.equal(
    eventText('network', undefined, 'node', 'api.anthropic.com:443', '/Users/x'),
    'node connected to api.anthropic.com:443',
  );
});

test('receipt matches the spec wording', () => {
  const text = receiptText({
    durationSeconds: 14 * 60,
    projectName: 'truck-sim',
    projectFileCount: 42,
    outsideFiles: ['/Users/x/.ssh/config', '/Users/x/Documents/notes.md'],
    outsideTotalCount: 2,
    hostCount: 3,
    home: '/Users/x',
  });
  assert.equal(
    text,
    'In 14 minutes it touched 42 files in truck-sim, and 2 files outside it (~/.ssh/config, ~/Documents/notes.md), and connected to 3 hosts.',
  );
});

test('receipt with nothing outside the project', () => {
  const text = receiptText({
    durationSeconds: 300,
    projectName: 'x',
    projectFileCount: 1,
    outsideFiles: [],
    outsideTotalCount: 0,
    hostCount: 1,
    home: '/Users/x',
  });
  assert.match(text, /nothing outside it/);
  assert.match(text, /In 5 minutes/);
});

test('receipt caps the example list', () => {
  const text = receiptText({
    durationSeconds: 600,
    projectName: 'x',
    projectFileCount: 5,
    outsideFiles: ['/Users/x/a', '/Users/x/b', '/Users/x/c', '/Users/x/d'],
    outsideTotalCount: 4,
    hostCount: 0,
    home: '/Users/x',
  });
  assert.match(text, /and 1 more/);
  assert.ok(!text.includes('~/d,'));
});

test('canAlsoLine builds honest phrases from services', () => {
  assert.equal(
    canAlsoLine('Ghostty', ['screen recording', 'full disk access']),
    'Can also see your screen and read every file you own, through Ghostty\'s permissions.',
  );
  assert.equal(canAlsoLine('Terminal', []), null);
  assert.equal(
    canAlsoLine('iTerm2', ['accessibility']),
    'Can also control your keyboard and mouse, through iTerm2\'s permissions.',
  );
});
