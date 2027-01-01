import { parsePs } from './ps.js';
import { findAgentRoots } from './agents.js';
import type { Watcher } from './state.js';
import type { SnapshotSource } from './runner.js';

// Drives the one-second pipeline: one ps, then at most two batched lsof
// calls covering only agent tree pids. A tick that overruns its interval is
// never compounded: the next tick is skipped instead.
export class WatchLoop {
  private readonly source: SnapshotSource;
  private readonly watcher: Watcher;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private busy = false;
  private onTickEnd: (() => void) | null = null;

  constructor(source: SnapshotSource, watcher: Watcher, intervalMs: number) {
    this.source = source;
    this.watcher = watcher;
    this.intervalMs = intervalMs;
  }

  setTickListener(listener: () => void): void {
    this.onTickEnd = listener;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    void this.tickOnce();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async tickOnce(): Promise<void> {
    if (!this.busy) {
      this.busy = true;
      try {
        const psOutput = await this.source.ps();
        const agentPids = this.agentPidsFromPs(psOutput);
        let lsofFilesOutput = '';
        let lsofNetOutput = '';
        if (agentPids.length > 0) {
          [lsofFilesOutput, lsofNetOutput] = await Promise.all([
            this.source.lsofFiles(agentPids),
            this.source.lsofNet(agentPids),
          ]);
        }
        this.watcher.tick({
          psOutput,
          lsofFilesOutput,
          lsofNetOutput,
          now: Date.now(),
        });
      } catch {
        // a failed tick must never kill the watcher; the next tick retries
      } finally {
        this.busy = false;
        if (this.onTickEnd) {
          this.onTickEnd();
        }
      }
    }
    if (this.running) {
      this.timer = setTimeout(() => {
        void this.tickOnce();
      }, this.intervalMs);
    }
  }

  private agentPidsFromPs(psOutput: string): number[] {
    const processes = parsePs(psOutput);
    const roots = findAgentRoots(processes);
    const pids = new Set<number>();
    for (const root of roots) {
      for (const proc of root.tree) {
        pids.add(proc.pid);
      }
    }
    return [...pids];
  }
}
