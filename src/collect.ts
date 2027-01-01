import { execFile } from 'node:child_process';
import { scanInstalledApps } from './scan-apps.js';
import { scanLaunchItems } from './launch-items.js';
import { collectTcc } from './tcc.js';
import { buildClientFilter } from './attribute.js';
import type { RawScan } from './types.js';

export function macosVersion(): Promise<string> {
  return new Promise((resolve) => {
    execFile('/usr/bin/sw_vers', ['-productVersion'], { timeout: 3000 }, (error, stdout) => {
      if (error) {
        resolve('');
        return;
      }
      resolve(stdout.trim());
    });
  });
}

export async function collectScan(): Promise<{ scan: RawScan; version: string }> {
  const apps = await scanInstalledApps();
  const filter = buildClientFilter(apps);
  const [tcc, launchItems, version] = await Promise.all([
    collectTcc({ clientFilter: filter }),
    scanLaunchItems(),
    macosVersion(),
  ]);
  return { scan: { apps, tcc, launchItems }, version };
}
