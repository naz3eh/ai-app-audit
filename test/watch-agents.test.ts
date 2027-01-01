import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePs } from '../src/watch/ps.js';
import { findAgentRoots, matchAllAgents } from '../src/watch/agents.js';
import { matchAgentRule, AGENT_RULES } from '../src/watch/known-agents.js';

test('claude basename matches Claude Code', () => {
  const rule = matchAgentRule('claude', '/Users/x/.local/bin/claude');
  assert.ok(rule);
  assert.equal(rule.name, 'Claude Code');
});

test('node with claude-code in argv matches Claude Code', () => {
  const rule = matchAgentRule('node', 'node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js');
  assert.ok(rule);
  assert.equal(rule.name, 'Claude Code');
});

test('other agent basenames match their rules', () => {
  for (const [binary, expected] of [
    ['codex', 'Codex'],
    ['gemini', 'Gemini CLI'],
    ['opencode', 'OpenCode'],
    ['aider', 'Aider'],
    ['t3code', 't3code'],
  ] as const) {
    const rule = matchAgentRule(binary, `/usr/local/bin/${binary}`);
    assert.ok(rule, `expected a rule for ${binary}`);
    assert.equal(rule.name, expected);
  }
});

test('cursor-agent really runs as node with a versioned path (verified with ps)', () => {
  const rule = matchAgentRule(
    'node',
    '/Users/x/.local/share/cursor-agent/versions/2025.09.18-7ae6800/node --use-system-ca /Users/x/.local/share/cursor-agent/versions/2025.09.18-7ae6800/index.js',
  );
  assert.ok(rule);
  assert.equal(rule.name, 'Cursor Agent');
  assert.equal(rule.verified, true);
  // plain node processes must not match
  assert.equal(matchAgentRule('node', 'node server.js'), null);
});

test('unrelated processes do not match', () => {
  assert.equal(matchAgentRule('bash', '/bin/bash -c ls'), null);
  assert.equal(matchAgentRule('node', 'node server.js'), null);
  assert.equal(matchAgentRule('git', 'git status'), null);
});

test('the rules table is one line per agent with honest verification flags', () => {
  const claude = AGENT_RULES.find((r) => r.basename === 'claude');
  assert.ok(claude);
  assert.equal(claude.verified, true);
  const codex = AGENT_RULES.find((r) => r.basename === 'codex');
  assert.ok(codex);
  assert.equal(codex.verified, false);
});

const TREE = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  900     1     0   02:00:00 /Applications/Ghostty.app/Contents/MacOS/ghostty /Applications/Ghostty.app/Contents/MacOS/ghostty
  950   900     0   01:00:00 -zsh              -zsh
  990   950     0   00:00:30 /Users/x/.local/bin/claude /Users/x/.local/bin/claude
  991   990     0   00:00:29 node              node /Users/x/.claude/mcp/server.js
  995   991     0   00:00:10 /bin/bash         /bin/bash -c ls
`;

test('findAgentRoots finds the root and the whole tree', () => {
  const roots = findAgentRoots(parsePs(TREE));
  assert.equal(roots.length, 1);
  assert.equal(roots[0]?.root.pid, 990);
  assert.deepEqual(roots[0]?.tree.map((p) => p.pid).sort(), [990, 991, 995]);
});

test('findAgentRoots discovers the host app from ancestors', () => {
  const roots = findAgentRoots(parsePs(TREE));
  assert.equal(roots[0]?.hostAppPath, '/Applications/Ghostty.app');
});

test('nested agent processes do not double count', () => {
  const nested = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  100     1     0   00:10:00 /bin/bash         /Users/x/.local/bin/claude
  200   100     0   00:05:00 node              node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js
`;
  const roots = findAgentRoots(parsePs(nested));
  assert.equal(roots.length, 1);
  assert.equal(roots[0]?.root.pid, 100);
  assert.equal(roots[0]?.tree.length, 2);
});

test('two separate agents produce two roots', () => {
  const two = `    1     0     0 01-09:33:14 /sbin/launchd    /sbin/launchd
  100     1     0   00:10:00 /bin/bash         /Users/x/.local/bin/claude
  300     1     0   00:10:00 /bin/bash         /usr/local/bin/codex
`;
  const roots = findAgentRoots(parsePs(two));
  assert.equal(roots.length, 2);
});

test('matchAllAgents matches every rule-matching process', () => {
  const matched = matchAllAgents(parsePs(TREE));
  assert.equal(matched.size, 1);
  assert.ok(matched.has(990));
});
