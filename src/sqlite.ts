import { execFile } from 'node:child_process';

export interface SqliteResult {
  ok: boolean;
  rows: Record<string, unknown>[];
  error?: string;
}

export function sqliteQuery(dbPath: string, sql: string): Promise<SqliteResult> {
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/sqlite3',
      ['-readonly', '-json', dbPath, sql],
      { timeout: 8000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          resolve({ ok: false, rows: [], error: (stderr || error.message || 'unknown error').trim() });
          return;
        }
        const text = stdout.trim();
        if (text === '') {
          resolve({ ok: true, rows: [] });
          return;
        }
        try {
          const parsed = JSON.parse(text);
          resolve({ ok: true, rows: Array.isArray(parsed) ? parsed : [] });
        } catch {
          resolve({ ok: false, rows: [], error: 'could not parse sqlite3 json output' });
        }
      },
    );
  });
}
