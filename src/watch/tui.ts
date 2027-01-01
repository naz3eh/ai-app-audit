import readline from 'node:readline';
import type { Watcher, AgentCard } from './state.js';
import type { EventLog, WatchEvent } from './events.js';
import { headline, canAlsoLine, permissionsUnknownLine } from './sentences.js';

const ESC = '\u001b';
const CSI = `${ESC}[`;
const ALT_SCREEN_ON = `${CSI}?1049h`;
const ALT_SCREEN_OFF = `${CSI}?1049l`;
const CURSOR_HIDE = `${CSI}?25l`;
const CURSOR_SHOW = `${CSI}?25h`;
const HOME = `${CSI}H`;
const CLEAR = `${CSI}2J`;

export interface TuiColors {
  green(s: string): string;
  yellow(s: string): string;
  red(s: string): string;
  bold(s: string): string;
  dim(s: string): string;
}

export function makeColors(enabled: boolean): TuiColors {
  if (!enabled) {
    const plain = (s: string) => s;
    return { green: plain, yellow: plain, red: plain, bold: plain, dim: plain };
  }
  const wrap = (code: string) => (s: string) => `${CSI}${code}m${s}${CSI}0m`;
  return {
    green: wrap('32'),
    yellow: wrap('33'),
    red: wrap('31'),
    bold: wrap('1'),
    dim: wrap('2'),
  };
}

export function stripAnsi(s: string): string {
  return s.replace(new RegExp('\\u001b\\[[0-9;?]*[a-zA-Z]', 'g'), '');
}

export function truncate(s: string, width: number): string {
  const plain = stripAnsi(s);
  if (plain.length <= width) {
    return s;
  }
  if (width <= 1) {
    return plain.slice(0, width);
  }
  return `${plain.slice(0, width - 1)}…`;
}

function timeOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function shortenHome(path: string, home: string): string {
  if (path.startsWith(`${home}/`)) {
    return `~/${path.slice(home.length + 1)}`;
  }
  return path;
}

export interface FrameState {
  cards: AgentCard[];
  events: WatchEvent[];
  selected: number;
  detailKey: string | null;
  paused: boolean;
  intervalMs: number;
  home: string;
  colors: TuiColors;
  width: number;
  height: number;
  copiedFlash: boolean;
  resolveNames: boolean;
  fdaStatus: string;
  terminalRows: { name: string; services: string[] }[];
  foldersFor: (agentKey: string) => string[];
  now: number;
}

function severityColor(colors: TuiColors, severity: string): (s: string) => string {
  if (severity === 'red') {
    return colors.red;
  }
  if (severity === 'yellow') {
    return colors.yellow;
  }
  return colors.green;
}

function cardHeadline(card: AgentCard): string {
  if (card.exited) {
    return 'finished';
  }
  const fileCount = new Set(card.openFiles.map((f) => f.path)).size;
  const hostCount = card.connections.filter((c) => c.open).length;
  return headline(fileCount, hostCount, !card.exited);
}

export function agentCounts(cards: AgentCard[]): { active: number; outside: number } {
  let active = 0;
  let outside = 0;
  for (const card of cards) {
    if (card.exited) {
      continue;
    }
    active += 1;
    if (card.openFiles.some((f) => f.pathClass === 'personal' || f.pathClass === 'secret')) {
      outside += 1;
    }
  }
  return { active, outside };
}

export function renderMainView(state: FrameState): string[] {
  const { colors, width, home } = state;
  const lines: string[] = [];
  const { active, outside } = agentCounts(state.cards);
  const agentPart =
    active === 0 ? 'no agents running' : `${active} agent${active === 1 ? '' : 's'} running`;
  const outsidePart = outside > 0 ? ` | ${outside} outside its project` : '';
  const hostnames = state.resolveNames ? 'hostnames: on' : 'hostnames: off (offline)';
  const title = `ai-app-audit watch`;
  const meta = `${agentPart}${outsidePart} | ${hostnames} | ${state.fdaStatus}${state.paused ? ' | paused' : ''}`;
  lines.push(`${colors.bold(title)}  ${colors.dim(meta)}`);
  lines.push(colors.dim('-'.repeat(Math.min(width, 100))));

  if (state.cards.length === 0) {
    lines.push('');
    lines.push('No agents running. Start Claude Code, Codex, t3code or Cursor and they appear here.');
    lines.push('');
    if (state.terminalRows.length > 0) {
      lines.push(colors.dim('Terminals and editors with powerful permissions on this Mac:'));
      for (const row of state.terminalRows) {
        lines.push(`  ${row.name}: ${row.services.join(', ')}`);
      }
      lines.push('');
    }
    lines.push(colors.dim('Checked every second. Very quick file reads can be missed. Read-only.'));
    if (!state.resolveNames) {
      lines.push(colors.dim('Nothing leaves this Mac.'));
    }
    return lines;
  }

  for (const card of state.cards) {
    const idx = state.cards.indexOf(card);
    const selected = idx === state.selected && state.detailKey === null;
    const name = card.name.toUpperCase();
    const head = cardHeadline(card);
    const titleLine = `${name} - ${head}`;
    const redFlash = card.lastRedAt > 0 && state.now - card.lastRedAt < 5000;
    const titleColor = redFlash ? colors.red : colors.bold;
    lines.push(selected ? titleColor(`> ${titleLine}`) : titleColor(titleLine));
    const project = card.projectRoot ? shortenHome(card.projectRoot, home) : 'unknown folder';
    lines.push(colors.dim(`${project}, running in ${card.host.name}`));
    const canAlso = canAlsoLine(card.host.name, card.host.services);
    if (canAlso) {
      lines.push(colors.dim(canAlso));
    } else if (card.host.permissionsUnknown) {
      lines.push(colors.dim(permissionsUnknownLine()));
    }
    if (card.exited && card.receipt) {
      lines.push(colors.dim(card.receipt));
    }
    if (!card.verified) {
      lines.push(colors.dim(`(detection rule for ${card.name} is unverified)`));
    }
    const agentEvents = state.events
      .filter((e) => e.agentKey === card.key && e.kind !== 'lifecycle')
      .slice(-5);
    for (const event of agentEvents) {
      const color = severityColor(colors, event.severity);
      const tag = event.severity === 'green' ? 'green ' : event.severity === 'yellow' ? 'yellow' : 'red   ';
      lines.push(`  ${color(`${tag} ${timeOf(event.time)} ${event.text}`)}`);
    }
    lines.push('');
    if (lines.length > state.height - 6) {
      lines.push(colors.dim('(more below, use the web UI for the full list)'));
      break;
    }
  }

  if (state.cards.length > 0 && state.cards.every((c) => c.exited)) {
    lines.push(colors.dim('All agents have finished.'));
  }
  return lines;
}

export function renderDetailView(state: FrameState, card: AgentCard): string[] {
  const { colors, home, width } = state;
  void width;
  const lines: string[] = [];
  lines.push(colors.bold(`${card.name.toUpperCase()} - ${cardHeadline(card)}`));
  const project = card.projectRoot ? shortenHome(card.projectRoot, home) : 'unknown folder';
  lines.push(colors.dim(`${project}, running in ${card.host.name}, pid ${card.rootPid}`));
  const canAlso = canAlsoLine(card.host.name, card.host.services);
  if (canAlso) {
    lines.push(colors.dim(canAlso));
  } else if (card.host.permissionsUnknown) {
    lines.push(colors.dim(permissionsUnknownLine()));
  }
  lines.push('');

  lines.push(colors.bold('processes'));
  const byPid = new Map(card.processes.map((p) => [p.pid, p]));
  const renderProc = (pid: number, depth: number) => {
    const proc = byPid.get(pid);
    if (!proc || lines.length > state.height - 10) {
      return;
    }
    const fileCount = card.openFiles.filter((f) => f.pid === pid).length;
    const connCount = card.connections.filter((c) => c.open && c.pids.includes(pid)).length;
    const bits: string[] = [];
    if (fileCount > 0) {
      bits.push(`${fileCount} file${fileCount === 1 ? '' : 's'}`);
    }
    if (connCount > 0) {
      bits.push(`${connCount} connection${connCount === 1 ? '' : 's'}`);
    }
    const suffix = bits.length > 0 ? ` - ${bits.join(', ')}` : '';
    lines.push(`  ${'  '.repeat(depth)}${proc.basename} (${proc.pid})${colors.dim(suffix)}`);
    for (const p of card.processes.filter((x) => x.ppid === pid)) {
      renderProc(p.pid, depth + 1);
    }
  };
  renderProc(card.rootPid, 0);
  lines.push('');

  lines.push(colors.bold('open files'));
  const seenPaths = new Map<string, string>();
  for (const file of card.openFiles) {
    if (!seenPaths.has(file.path)) {
      seenPaths.set(file.path, file.pathClass);
    }
  }
  if (seenPaths.size === 0) {
    lines.push(colors.dim('  none right now'));
  }
  for (const [path, pathClass] of [...seenPaths].slice(0, 10)) {
    const color = pathClass === 'secret' ? colors.red : pathClass === 'personal' ? colors.yellow : colors.green;
    lines.push(`  ${color(shortenHome(path, home))}`);
  }
  if (seenPaths.size > 10) {
    lines.push(colors.dim(`  and ${seenPaths.size - 10} more`));
  }
  lines.push('');

  lines.push(colors.bold('connections'));
  const conns = card.connections;
  if (conns.length === 0) {
    lines.push(colors.dim('  none yet'));
  }
  for (const conn of conns.slice(0, 10)) {
    const name = conn.resolved ? `${conn.resolved} (${conn.host})` : conn.host;
    const state2 = conn.open ? 'open' : 'closed';
    lines.push(`  ${colors.green(`${name}:${conn.port}`)} ${colors.dim(`${state2}, first seen ${timeOf(conn.firstSeen)}`)}`);
  }
  lines.push('');

  const folders = state.foldersFor(card.key).filter((f) => f !== '/');
  if (folders.length > 0) {
    lines.push(colors.bold('folders touched'));
    for (const folder of folders.slice(0, 8)) {
      lines.push(`  ${shortenHome(folder, home)}`);
    }
    if (folders.length > 8) {
      lines.push(colors.dim(`  and ${folders.length - 8} more`));
    }
    lines.push('');
  }

  lines.push(colors.bold('activity'));
  const agentEvents = state.events.filter((e) => e.agentKey === card.key).slice(-8);
  for (const event of agentEvents) {
    const color = severityColor(colors, event.severity);
    lines.push(`  ${color(`${timeOf(event.time)} ${event.text}`)}`);
  }
  if (card.exited && card.receipt) {
    lines.push('');
    lines.push(colors.bold('receipt'));
    lines.push(`  ${card.receipt}`);
  }
  return lines;
}

export interface TuiDeps {
  watcher: Watcher;
  events: EventLog;
  intervalMs: number;
  home: string;
  input: NodeJS.ReadStream;
  output: NodeJS.WriteStream;
  copyToClipboard: (text: string) => void;
  onQuit: () => void;
  colorEnabled: boolean;
  resolveNames: boolean;
  fdaStatus: string;
  terminalRows: { name: string; services: string[] }[];
}

export class Tui {
  private readonly deps: TuiDeps;
  private readonly colors: TuiColors;
  private selected = 0;
  private detailKey: string | null = null;
  private paused = false;
  private copiedFlashUntil = 0;
  private active = false;
  private readonly keyHandler: (str: string, key: readline.Key) => void;
  private readonly resizeHandler: () => void;

  constructor(deps: TuiDeps) {
    this.deps = deps;
    this.colors = makeColors(deps.colorEnabled);
    this.keyHandler = (_str, key) => this.onKey(key);
    this.resizeHandler = () => this.render();
  }

  enter(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    const { input, output } = this.deps;
    output.write(ALT_SCREEN_ON + CURSOR_HIDE + CLEAR + HOME);
    readline.emitKeypressEvents(input);
    if (input.isTTY) {
      input.setRawMode(true);
    }
    input.on('keypress', this.keyHandler);
    input.resume();
    this.deps.output.on('resize', this.resizeHandler);
    this.render();
  }

  restore(): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    const { input, output } = this.deps;
    input.off('keypress', this.keyHandler);
    output.off('resize', this.resizeHandler);
    if (input.isTTY) {
      input.setRawMode(false);
    }
    input.pause();
    output.write(CURSOR_SHOW + ALT_SCREEN_OFF);
  }

  isActive(): boolean {
    return this.active;
  }

  private onKey(key: readline.Key): void {
    if (!key) {
      return;
    }
    const cards = this.deps.watcher.agentCards();
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
      this.quit();
      return;
    }
    if (key.name === 'escape') {
      this.detailKey = null;
      this.render(true);
      return;
    }
    if (key.name === 'p') {
      this.paused = !this.paused;
      this.render(true);
      return;
    }
    if (key.name === 'c') {
      this.copyReceipt();
      return;
    }
    if (this.detailKey) {
      return;
    }
    if (key.name === 'up') {
      this.selected = Math.max(0, this.selected - 1);
      this.render(true);
      return;
    }
    if (key.name === 'down') {
      this.selected = Math.min(Math.max(0, cards.length - 1), this.selected + 1);
      this.render(true);
      return;
    }
    if (key.name === 'return') {
      const card = cards[this.selected];
      if (card) {
        this.detailKey = card.key;
        this.render(true);
      }
    }
  }

  private copyReceipt(): void {
    const cards = this.deps.watcher.agentCards();
    const card = this.detailKey
      ? cards.find((c) => c.key === this.detailKey)
      : cards[this.selected];
    if (!card) {
      return;
    }
    const lines = [
      `${card.name} - ${cardHeadline(card)}`,
      card.receipt ?? 'still running, no receipt yet',
    ];
    this.deps.copyToClipboard(lines.join('\n'));
    this.copiedFlashUntil = Date.now() + 1500;
    this.render();
  }

  private quit(): void {
    this.restore();
    this.deps.onQuit();
  }

  render(force = false): void {
    if (!this.active || (this.paused && !force)) {
      return;
    }
    const output = this.deps.output;
    const width = output.columns ?? 100;
    const height = output.rows ?? 30;
    const cards = this.deps.watcher.agentCards();
    const state: FrameState = {
      cards,
      events: this.deps.events.all(),
      selected: this.selected,
      detailKey: this.detailKey,
      paused: this.paused,
      intervalMs: this.deps.intervalMs,
      home: this.deps.home,
      colors: this.colors,
      width,
      height,
      copiedFlash: Date.now() < this.copiedFlashUntil,
      resolveNames: this.deps.resolveNames,
      fdaStatus: this.deps.fdaStatus,
      terminalRows: this.deps.terminalRows,
      foldersFor: (key) => this.deps.watcher.foldersFor(key),
      now: Date.now(),
    };
    let lines: string[];
    if (this.detailKey) {
      const card = cards.find((c) => c.key === this.detailKey);
      lines = card ? renderDetailView(state, card) : renderMainView(state);
      if (!card) {
        this.detailKey = null;
      }
    } else {
      lines = renderMainView(state);
    }
    const maxLines = height - 2;
    const visible = lines.slice(0, maxLines).map((l) => truncate(l, width));
    const hints = state.copiedFlash
      ? 'receipt copied'
      : this.detailKey
        ? 'esc back | c copy receipt | p pause | q quit'
        : 'up/down select | enter details | p pause | c copy receipt | q quit';
    visible.push('');
    visible.push(this.colors.dim(hints));
    output.write(HOME + CLEAR + visible.join('\n'));
  }
}

