import { parsePs, type ProcessInfo } from './ps.js';
import { findAgentRoots, type AgentRoot } from './agents.js';
import { parseLsofFiles, parseLsofNet, type LsofFileEntry, type LsofNetEntry } from './lsof.js';
import { classifyPath, isIgnoredNoise, type ClassifyContext, type PathClass } from './classify.js';
import { EventLog } from './events.js';
import { eventText, outsideFileClass, receiptText } from './sentences.js';
import { Resolver, isPrivateOrLocalIp } from './resolver.js';
import { Notifier } from './notify.js';

export interface HostInfo {
  appPath: string | null;
  bundleId: string | null;
  name: string;
  services: string[];
  permissionsUnknown: boolean;
}

export interface ConnectionInfo {
  host: string;
  port: number;
  resolved: string | null;
  firstSeen: number;
  lastSeen: number;
  sockets: number;
  open: boolean;
  pids: number[];
}

export interface OpenFileInfo {
  path: string;
  pathClass: PathClass;
  pid: number;
  processName: string;
}

export interface AgentCard {
  key: string;
  name: string;
  rootPid: number;
  rootArgs: string;
  firstSeen: number;
  lastSeen: number;
  exited: boolean;
  exitTime: number;
  pids: number[];
  processes: { pid: number; ppid: number; basename: string; args: string }[];
  projectRoot: string;
  host: HostInfo;
  openFiles: OpenFileInfo[];
  connections: ConnectionInfo[];
  verified: boolean;
  note: string;
  receipt: string | null;
  lastRedAt: number;
}

interface CardInternal {
  card: AgentCard;
  installDirs: string[];
  openKeys: Set<string>;
  recentFileEvents: Map<string, number>;
  projectFilesEver: Set<string>;
  outsideFilesEver: Map<string, number>;
  hostsEver: Set<string>;
  seenHosts: Set<string>;
  connMap: Map<string, ConnectionInfo>;
  foldersEver: Set<string>;
}

export interface TickInput {
  psOutput: string;
  lsofFilesOutput: string;
  lsofNetOutput: string;
  now: number;
}

export interface WatcherOptions {
  home: string;
  events: EventLog;
  notifier: Notifier;
  resolveNames: boolean;
  lookupServices?: (bundleId: string) => string[];
  lookupAppInfo?: (appPath: string) => { bundleId: string | null; name: string } | null;
  permissionsUnknown?: () => boolean;
}

const FILE_EVENT_SUPPRESS_MS = 10_000;
const FILE_TYPES = new Set(['REG', 'VREG', 'DIR', 'VDIR']);

export class Watcher {
  private readonly home: string;
  private readonly events: EventLog;
  private readonly notifier: Notifier;
  private readonly resolveNames: boolean;
  private readonly resolver = new Resolver();
  private readonly lookupServices?: (bundleId: string) => string[];
  private readonly lookupAppInfo?: (appPath: string) => { bundleId: string | null; name: string } | null;
  private readonly permissionsUnknown: () => boolean;
  private readonly cards = new Map<string, CardInternal>();
  private readonly rootPidToKey = new Map<number, string>();
  private readonly appInfoCache = new Map<string, { bundleId: string | null; name: string } | null>();

  constructor(opts: WatcherOptions) {
    this.home = opts.home;
    this.events = opts.events;
    this.notifier = opts.notifier;
    this.resolveNames = opts.resolveNames;
    this.lookupServices = opts.lookupServices;
    this.lookupAppInfo = opts.lookupAppInfo;
    this.permissionsUnknown = opts.permissionsUnknown ?? (() => false);
  }

  foldersFor(agentKey: string): string[] {
    const internal = this.cards.get(agentKey);
    if (!internal) {
      return [];
    }
    return [...internal.foldersEver].sort();
  }

  agentCards(): AgentCard[] {
    return [...this.cards.values()]
      .map((internal) => internal.card)
      .sort((a, b) => {
        if (a.exited !== b.exited) {
          return a.exited ? 1 : -1;
        }
        return a.firstSeen - b.firstSeen;
      });
  }

  tick(input: TickInput): void {
    const processes = parsePs(input.psOutput);
    const roots = findAgentRoots(processes);
    const fileEntries = parseLsofFiles(input.lsofFilesOutput);
    const netEntries = parseLsofNet(input.lsofNetOutput);

    const cwdByPid = new Map<number, string>();
    for (const entry of fileEntries) {
      if (entry.fd === 'cwd' && !cwdByPid.has(entry.pid)) {
        cwdByPid.set(entry.pid, entry.path);
      }
    }

    const activeRootPids = new Set<number>();

    for (const root of roots) {
      activeRootPids.add(root.root.pid);
      let internal = this.cardForRootPid(root.root.pid);
      if (!internal) {
        internal = this.createCard(root, input.now);
      }
      const card = internal.card;
      card.lastSeen = input.now;
      card.pids = root.tree.map((proc) => proc.pid);
      card.processes = root.tree.map((proc) => ({
        pid: proc.pid,
        ppid: proc.ppid,
        basename: proc.basename,
        args: proc.args,
      }));
      card.host = this.buildHost(root.hostAppPath, root.ancestors);
      const cwd = cwdByPid.get(root.root.pid);
      if (cwd) {
        card.projectRoot = cwd;
      }
      this.processFiles(internal, fileEntries, input.now);
      this.processNetwork(internal, netEntries, input.now);
    }

    for (const [key, internal] of this.cards) {
      if (!internal.card.exited && !activeRootPids.has(internal.card.rootPid)) {
        this.finishCard(key, internal, input.now);
      }
    }
  }

  private cardForRootPid(rootPid: number): CardInternal | undefined {
    const key = this.rootPidToKey.get(rootPid);
    if (!key) {
      return undefined;
    }
    const internal = this.cards.get(key);
    if (!internal || internal.card.exited) {
      return undefined;
    }
    return internal;
  }

  private appInfo(appPath: string): { bundleId: string | null; name: string } | null {
    if (this.appInfoCache.has(appPath)) {
      return this.appInfoCache.get(appPath) ?? null;
    }
    let info: { bundleId: string | null; name: string } | null = null;
    if (this.lookupAppInfo) {
      try {
        info = this.lookupAppInfo(appPath);
      } catch {
        info = null;
      }
    }
    // only positive results are cached: a miss may be a lookup still in
    // flight, and the next tick should try again
    if (info) {
      this.appInfoCache.set(appPath, info);
    }
    return info;
  }

  private buildHost(hostAppPath: string | null, ancestors: ProcessInfo[]): HostInfo {
    if (hostAppPath) {
      const info = this.appInfo(hostAppPath);
      const fallbackName = (hostAppPath.split('/').pop() ?? '').replace(/\.app$/, '');
      const name = info?.name || fallbackName;
      let services: string[] = [];
      if (info?.bundleId && this.lookupServices) {
        try {
          services = this.lookupServices(info.bundleId);
        } catch {
          services = [];
        }
      }
      const unknown = services.length === 0 && this.permissionsUnknown();
      return { appPath: hostAppPath, bundleId: info?.bundleId ?? null, name, services, permissionsUnknown: unknown };
    }
    const parent = ancestors[0];
    return {
      appPath: null,
      bundleId: null,
      name: parent ? parent.basename : 'unknown host',
      services: [],
      permissionsUnknown: false,
    };
  }

  private createCard(root: AgentRoot, now: number): CardInternal {
    const key = `${root.root.pid}-${now}`;
    const host = this.buildHost(root.hostAppPath, root.ancestors);
    const card: AgentCard = {
      key,
      name: root.rule.name,
      rootPid: root.root.pid,
      rootArgs: root.root.args,
      firstSeen: now,
      lastSeen: now,
      exited: false,
      exitTime: 0,
      pids: root.tree.map((proc) => proc.pid),
      processes: [],
      projectRoot: '',
      host,
      openFiles: [],
      connections: [],
      verified: root.rule.verified,
      note: root.rule.note,
      receipt: null,
      lastRedAt: 0,
    };
    const internal: CardInternal = {
      card,
      installDirs: root.rule.installDirs,
      openKeys: new Set<string>(),
      recentFileEvents: new Map<string, number>(),
      projectFilesEver: new Set<string>(),
      outsideFilesEver: new Map<string, number>(),
      hostsEver: new Set<string>(),
      seenHosts: new Set<string>(),
      connMap: new Map<string, ConnectionInfo>(),
      foldersEver: new Set<string>(),
    };
    this.cards.set(key, internal);
    this.rootPidToKey.set(root.root.pid, key);
    this.events.push({
      time: now,
      agentKey: key,
      agentName: card.name,
      rootPid: card.rootPid,
      processName: root.root.basename,
      pid: root.root.pid,
      kind: 'lifecycle',
      severity: 'green',
      text: `${card.name} started, running in ${host.name}`,
    });
    return internal;
  }

  private contextFor(card: AgentCard, installDirs: string[]): ClassifyContext {
    return {
      home: this.home,
      projectRoot: card.projectRoot,
      agentInstallDirs: installDirs,
      hostAppPath: card.host.appPath ?? undefined,
    };
  }

  private processFiles(internal: CardInternal, entries: LsofFileEntry[], now: number): void {
    const card = internal.card;
    const ctx = this.contextFor(card, internal.installDirs);
    const pidSet = new Set(card.pids);
    const openFiles: OpenFileInfo[] = [];
    const currentKeys = new Set<string>();

    for (const entry of entries) {
      if (!pidSet.has(entry.pid)) {
        continue;
      }
      if (!FILE_TYPES.has(entry.type)) {
        continue;
      }
      if (entry.fd === 'cwd' || entry.fd === 'txt' || entry.fd === 'mem') {
        continue;
      }
      const path = entry.path;
      if (isIgnoredNoise(path, ctx)) {
        continue;
      }
      const pathClass = classifyPath(path, ctx);
      if (pathClass === 'ignored') {
        continue;
      }
      const key = `${entry.pid}:${path}`;
      currentKeys.add(key);
      openFiles.push({ path, pathClass, pid: entry.pid, processName: entry.command });
      if (pathClass === 'project') {
        internal.projectFilesEver.add(path);
      } else if (outsideFileClass(pathClass) && !internal.outsideFilesEver.has(path)) {
        internal.outsideFilesEver.set(path, now);
      }
      const parentDir = path.slice(0, path.lastIndexOf('/')) || '/';
      internal.foldersEver.add(parentDir);
      if (!internal.openKeys.has(key)) {
        const lastEmitted = internal.recentFileEvents.get(path);
        if (lastEmitted === undefined || now - lastEmitted >= FILE_EVENT_SUPPRESS_MS) {
          internal.recentFileEvents.set(path, now);
          const severity =
            pathClass === 'secret' ? 'red' : pathClass === 'personal' ? 'yellow' : 'green';
          const text = eventText('file', pathClass, entry.command, path, this.home);
          this.events.push({
            time: now,
            agentKey: card.key,
            agentName: card.name,
            rootPid: card.rootPid,
            processName: entry.command,
            pid: entry.pid,
            kind: 'file',
            severity,
            path,
            pathClass,
            text,
          });
          if (severity === 'red') {
            card.lastRedAt = now;
            const displayPath = path.startsWith(`${this.home}/`) ? `~/${path.slice(this.home.length + 1)}` : path;
            this.notifier.send(
              card.key,
              `${card.name} opened a secret file`,
              displayPath,
              now,
            );
          }
        }
      }
    }

    internal.openKeys.clear();
    for (const key of currentKeys) {
      internal.openKeys.add(key);
    }
    card.openFiles = openFiles;
  }

  private processNetwork(internal: CardInternal, entries: LsofNetEntry[], now: number): void {
    const card = internal.card;
    const pidSet = new Set(card.pids);

    for (const conn of internal.connMap.values()) {
      conn.open = false;
      conn.sockets = 0;
    }

    for (const entry of entries) {
      if (!pidSet.has(entry.pid)) {
        continue;
      }
      const endpointKey = `${entry.remoteHost}:${entry.remotePort}`;
      let conn = internal.connMap.get(endpointKey);
      if (!conn) {
        conn = {
          host: entry.remoteHost,
          port: entry.remotePort,
          resolved: null,
          firstSeen: now,
          lastSeen: now,
          sockets: 0,
          open: true,
          pids: [],
        };
        internal.connMap.set(endpointKey, conn);
      }
      conn.open = true;
      conn.lastSeen = now;
      conn.sockets += 1;
      if (!conn.pids.includes(entry.pid)) {
        conn.pids.push(entry.pid);
      }
      if (!conn.resolved && this.resolveNames && !isPrivateOrLocalIp(entry.remoteHost)) {
        conn.resolved = this.resolver.get(entry.remoteHost);
      }
      if (!internal.seenHosts.has(endpointKey)) {
        internal.seenHosts.add(endpointKey);
        internal.hostsEver.add(endpointKey);
        const text = eventText('network', undefined, entry.command, `${conn.host}:${conn.port}`, this.home);
        this.events.push({
          time: now,
          agentKey: card.key,
          agentName: card.name,
          rootPid: card.rootPid,
          processName: entry.command,
          pid: entry.pid,
          kind: 'network',
          severity: 'green',
          host: entry.remoteHost,
          port: entry.remotePort,
          text,
        });
      }
    }

    card.connections = [...internal.connMap.values()].sort((a, b) => a.firstSeen - b.firstSeen);
  }

  private finishCard(key: string, internal: CardInternal, now: number): void {
    const card = internal.card;
    card.exited = true;
    card.exitTime = now;
    card.openFiles = [];
    for (const conn of card.connections) {
      conn.open = false;
    }
    const projectName = card.projectRoot.split('/').filter(Boolean).pop() ?? 'the project';
    card.receipt = receiptText({
      durationSeconds: Math.max(0, (now - card.firstSeen) / 1000),
      projectName,
      projectFileCount: internal.projectFilesEver.size,
      outsideFiles: [...internal.outsideFilesEver.keys()],
      outsideTotalCount: internal.outsideFilesEver.size,
      hostCount: internal.hostsEver.size,
      home: this.home,
    });
    this.events.push({
      time: now,
      agentKey: key,
      agentName: card.name,
      rootPid: card.rootPid,
      processName: card.name,
      pid: card.rootPid,
      kind: 'lifecycle',
      severity: 'green',
      text: `${card.name} finished. ${card.receipt}`,
    });
  }
}
