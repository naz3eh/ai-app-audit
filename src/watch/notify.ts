import { execFile } from 'node:child_process';

const RATE_LIMIT_MS = 10_000;

// macOS notification delivery through osascript. Arguments travel through
// argv inside an `on run argv` handler, never interpolated into script text.
export class Notifier {
  private lastSent = new Map<string, number>();
  private enabled: boolean;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  send(agentKey: string, title: string, body: string, now = Date.now()): void {
    if (!this.enabled) {
      return;
    }
    const last = this.lastSent.get(agentKey) ?? 0;
    if (now - last < RATE_LIMIT_MS) {
      return;
    }
    this.lastSent.set(agentKey, now);
    execFile(
      '/usr/bin/osascript',
      [
        '-e', 'on run argv',
        '-e', 'display notification (item 2 of argv) with title (item 1 of argv)',
        '-e', 'end run',
        '--',
        title,
        body,
      ],
      { timeout: 5000 },
      () => undefined,
    );
  }
}
