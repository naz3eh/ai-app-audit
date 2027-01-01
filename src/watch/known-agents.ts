export interface AgentRule {
  name: string;
  basename?: string;
  argvIncludes?: string;
  installDirs: string[];
  verified: boolean;
  note: string;
}

// One line per agent: adding one is a one-line PR.
// Rules are matched against the executable basename of argv[0] and, when
// argvIncludes is set, require that substring in the full command line.
// verified is false until someone confirms the rule with ps on a real Mac.
// Agents spawned by desktop apps (Claude.app, ChatGPT.app, Cursor.app) are
// caught by the CLI basename rules, because the spawned process keeps its
// binary name wherever it lives; the host app line then attributes the card
// to the desktop app through the parent chain. Matching the desktop app's
// main process instead would fire whenever the app is merely open.
export const AGENT_RULES: AgentRule[] = [
  { name: 'Claude Code', basename: 'claude', installDirs: ['~/.claude'], verified: true, note: 'verified with ps on macOS 27 against the real CLI' },
  { name: 'Claude Code', basename: 'node', argvIncludes: '@anthropic-ai/claude-code', installDirs: ['~/.claude'], verified: false, note: 'unverified npm install layout' },
  { name: 'Codex', basename: 'codex', installDirs: ['~/.codex'], verified: false, note: 'unverified, no codex CLI on the dev machine' },
  { name: 't3code', basename: 't3code', installDirs: ['~/.t3code'], verified: false, note: 'unverified process name' },
  { name: 'Cursor Agent', basename: 'node', argvIncludes: 'cursor-agent/versions/', installDirs: ['~/.cursor'], verified: true, note: 'verified with ps on macOS 27: the real process is node running cursor-agent/versions/<v>/index.js' },
  { name: 'Cursor Agent', basename: 'cursor-agent', installDirs: ['~/.cursor'], verified: false, note: 'unverified direct-binary install layout' },
  { name: 'Gemini CLI', basename: 'gemini', installDirs: ['~/.gemini'], verified: false, note: 'unverified process name' },
  { name: 'OpenCode', basename: 'opencode', installDirs: ['~/.opencode'], verified: false, note: 'unverified process name' },
  { name: 'Aider', basename: 'aider', installDirs: ['~/.aider'], verified: false, note: 'unverified process name' },
];

export function matchAgentRule(basename: string, args: string): AgentRule | null {
  for (const rule of AGENT_RULES) {
    if (rule.basename && rule.basename !== basename) {
      continue;
    }
    if (!rule.basename && !rule.argvIncludes) {
      continue;
    }
    if (rule.argvIncludes && !args.includes(rule.argvIncludes)) {
      continue;
    }
    if (rule.basename && !rule.argvIncludes) {
      return rule;
    }
    if (rule.argvIncludes) {
      return rule;
    }
  }
  return null;
}
