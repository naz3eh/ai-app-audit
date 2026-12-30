import { execFile } from 'node:child_process';

export function plutilToJson(path: string): Promise<unknown | null> {
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/plutil',
      ['-convert', 'json', '-o', '-', path],
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve(null);
        }
      },
    );
  });
}

export function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
