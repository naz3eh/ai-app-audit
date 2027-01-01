import fs from 'node:fs';
import path from 'node:path';
import type { SnapshotSource } from './runner.js';

// Feeds recorded ps/lsof snapshots through the real pipeline, one set of
// files per tick: 000-ps.txt, 000-lsof-files.txt, 000-lsof-net.txt, then
// 001-* and so on. When the recordings run out the last tick repeats, so a
// replayed session ends exactly how it was recorded. The ps call count is
// the tick clock, which keeps ps and lsof reads aligned even when a tick
// skips lsof entirely.
export class ReplaySnapshotSource implements SnapshotSource {
  private readonly dir: string;
  private readonly indices: string[];
  private readonly home: string | undefined;
  private psCalls = 0;

  constructor(dir: string, home?: string) {
    this.dir = dir;
    const names = new Set<string>();
    if (fs.existsSync(dir)) {
      for (const file of fs.readdirSync(dir)) {
        const match = /^(\d+)-(ps|lsof-files|lsof-net)\.txt$/.exec(file);
        if (match && match[1]) {
          names.add(match[1]);
        }
      }
    }
    this.indices = [...names].sort();
    this.home = home;
  }

  tickCount(): number {
    return this.indices.length;
  }

  private readAt(index: string, kind: string): string {
    try {
      const raw = fs.readFileSync(path.join(this.dir, `${index}-${kind}.txt`), 'utf8');
      if (this.home) {
        return raw.split('%HOME%').join(this.home);
      }
      return raw;
    } catch {
      return '';
    }
  }

  private currentIndex(): string {
    return this.indices[Math.min(Math.max(0, this.psCalls - 1), this.indices.length - 1)] ?? '';
  }

  async ps(): Promise<string> {
    if (this.indices.length === 0) {
      return '';
    }
    const index = this.indices[Math.min(this.psCalls, this.indices.length - 1)] ?? '';
    this.psCalls += 1;
    return this.readAt(index, 'ps');
  }

  async lsofFiles(_pids: number[]): Promise<string> {
    if (this.indices.length === 0) {
      return '';
    }
    return this.readAt(this.currentIndex(), 'lsof-files');
  }

  async lsofNet(_pids: number[]): Promise<string> {
    if (this.indices.length === 0) {
      return '';
    }
    return this.readAt(this.currentIndex(), 'lsof-net');
  }
}
