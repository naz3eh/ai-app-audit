import type { ProcessInfo } from './ps.js';
import { ancestorsOf, appBundlePath, buildTree, descendantsOf } from './ps.js';
import { matchAgentRule, type AgentRule } from './known-agents.js';

export interface AgentMatch {
  proc: ProcessInfo;
  rule: AgentRule;
}

export interface AgentRoot {
  root: ProcessInfo;
  rule: AgentRule;
  tree: ProcessInfo[];
  ancestors: ProcessInfo[];
  hostAppPath: string | null;
}

export function matchAllAgents(processes: ProcessInfo[]): Map<number, AgentMatch> {
  const matched = new Map<number, AgentMatch>();
  for (const proc of processes) {
    const rule = matchAgentRule(proc.basename, proc.args);
    if (rule) {
      matched.set(proc.pid, { proc, rule });
    }
  }
  return matched;
}

function hasMatchedAncestor(
  proc: ProcessInfo,
  byPid: Map<number, ProcessInfo>,
  matched: Map<number, AgentMatch>,
): boolean {
  for (const ancestor of ancestorsOf(proc.pid, byPid)) {
    if (matched.has(ancestor.pid)) {
      return true;
    }
  }
  return false;
}

// Finds agent roots: matched processes with no matched ancestor. The tree is
// the root plus every descendant, matched or not, so shells and language
// runtimes spawned by the agent count toward the same card.
export function findAgentRoots(processes: ProcessInfo[]): AgentRoot[] {
  const byPid = new Map<number, ProcessInfo>();
  for (const proc of processes) {
    byPid.set(proc.pid, proc);
  }
  const matched = matchAllAgents(processes);
  const children = buildTree(processes);
  const roots: AgentRoot[] = [];
  for (const { proc, rule } of matched.values()) {
    if (hasMatchedAncestor(proc, byPid, matched)) {
      continue;
    }
    const tree = [proc, ...descendantsOf(proc.pid, children)];
    const ancestors = ancestorsOf(proc.pid, byPid);
    let hostAppPath: string | null = null;
    for (const ancestor of ancestors) {
      const bundle = appBundlePath(ancestor.args);
      if (bundle) {
        hostAppPath = bundle;
        break;
      }
    }
    roots.push({ root: proc, rule, tree, ancestors, hostAppPath });
  }
  return roots;
}
