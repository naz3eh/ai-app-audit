export interface ProcessInfo {
  pid: number;
  ppid: number;
  uid: number;
  etime: string;
  args: string;
  basename: string;
}

export function parseEtimeSeconds(etime: string): number {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(etime.trim());
  if (!match) {
    return 0;
  }
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3]);
  const seconds = Number(match[4]);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

// ps -axww -o pid=,ppid=,uid=,etime=,comm=,args= output.
// comm is truncated by ps and unreliable, so the remainder after the four
// numeric columns is treated as the full command line (args).
export function parsePs(output: string): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  for (const line of output.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const match = /^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(trimmed);
    if (!match) {
      continue;
    }
    const [, pid, ppid, uid, etime, , args] = match as unknown as [string, string, string, string, string, string, string];
    const firstToken = (args ?? '').split(/\s+/)[0] ?? '';
    const basename = firstToken.split('/').pop() ?? firstToken;
    out.push({
      pid: Number(pid),
      ppid: Number(ppid),
      uid: Number(uid),
      etime: etime ?? '',
      args: args ?? '',
      basename,
    });
  }
  return out;
}

export function buildTree(processes: ProcessInfo[]): Map<number, ProcessInfo[]> {
  const children = new Map<number, ProcessInfo[]>();
  for (const proc of processes) {
    const list = children.get(proc.ppid) ?? [];
    list.push(proc);
    children.set(proc.ppid, list);
  }
  return children;
}

export function descendantsOf(rootPid: number, children: Map<number, ProcessInfo[]>): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  const queue = [rootPid];
  const seen = new Set<number>();
  while (queue.length > 0) {
    const pid = queue.shift();
    if (pid === undefined || seen.has(pid)) {
      continue;
    }
    seen.add(pid);
    for (const child of children.get(pid) ?? []) {
      out.push(child);
      queue.push(child.pid);
    }
  }
  return out;
}

export function ancestorsOf(
  pid: number,
  byPid: Map<number, ProcessInfo>,
  limit = 32,
): ProcessInfo[] {
  const out: ProcessInfo[] = [];
  let current = byPid.get(pid);
  const seen = new Set<number>();
  while (current && current.ppid > 1 && !seen.has(current.ppid) && out.length < limit) {
    seen.add(current.ppid);
    const parent = byPid.get(current.ppid);
    if (!parent) {
      break;
    }
    out.push(parent);
    current = parent;
  }
  return out;
}

const APP_BUNDLE_RE = /((?:\/[^/]+)+?\.app)(?:\/|\s|$)/;

export function appBundlePath(text: string): string | null {
  const match = APP_BUNDLE_RE.exec(text);
  return match && match[1] ? match[1] : null;
}
