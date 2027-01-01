import { execFile } from 'node:child_process';

export interface CommandOutput {
  stdout: string;
  code: number;
}

export type CommandRunner = (file: string, args: string[], timeoutMs: number) => Promise<CommandOutput>;

export const execRunner: CommandRunner = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      let code = 0;
      if (error && typeof error.code === 'number') {
        code = error.code;
      } else if (error) {
        code = -1;
      }
      resolve({ stdout: stdout ?? '', code });
    });
  });

export interface SnapshotSource {
  ps(): Promise<string>;
  lsofFiles(pids: number[]): Promise<string>;
  lsofNet(pids: number[]): Promise<string>;
}

export class LiveSnapshotSource implements SnapshotSource {
  private readonly runner: CommandRunner;

  constructor(runner: CommandRunner = execRunner) {
    this.runner = runner;
  }

  async ps(): Promise<string> {
    const result = await this.runner(
      '/bin/ps',
      ['-axww', '-o', 'pid=,ppid=,uid=,etime=,comm=,args='],
      5000,
    );
    return result.stdout;
  }

  async lsofFiles(pids: number[]): Promise<string> {
    if (pids.length === 0) {
      return '';
    }
    const result = await this.runner(
      '/usr/sbin/lsof',
      ['-nP', '-w', '-F', 'pcftn', '-p', pids.join(',')],
      5000,
    );
    return result.stdout;
  }

  async lsofNet(pids: number[]): Promise<string> {
    if (pids.length === 0) {
      return '';
    }
    const result = await this.runner(
      '/usr/sbin/lsof',
      ['-nP', '-w', '-i', '-a', '-p', pids.join(','), '-F', 'pcnT'],
      5000,
    );
    return result.stdout;
  }
}
