import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { plutilToJson, asObject, asString } from './plist.js';
import { mapLimit } from './util.js';
import type { LaunchItem } from './types.js';

export interface LaunchScanOptions {
  home?: string;
  extraDirs?: Array<{ dir: string; domain: LaunchItem['domain'] }>;
}

export function launchDirs(home?: string): Array<{ dir: string; domain: LaunchItem['domain'] }> {
  const h = home ?? homedir();
  return [
    { dir: join(h, 'Library', 'LaunchAgents'), domain: 'user-agent' },
    { dir: join('/', 'Library', 'LaunchAgents'), domain: 'system-agent' },
    { dir: join('/', 'Library', 'LaunchDaemons'), domain: 'system-daemon' },
  ];
}

export function parseLaunchPlist(
  plist: unknown,
  plistPath: string,
  domain: LaunchItem['domain'],
): LaunchItem | null {
  const obj = asObject(plist);
  if (!obj) {
    return null;
  }
  const label = asString(obj.Label);
  if (!label) {
    return null;
  }
  let program = asString(obj.Program);
  let programArguments: string[] | undefined;
  if (Array.isArray(obj.ProgramArguments)) {
    programArguments = obj.ProgramArguments.filter((a): a is string => typeof a === 'string');
  }
  if (!program && programArguments && programArguments.length > 0) {
    program = programArguments[0];
  }
  return {
    plistPath,
    label,
    program,
    programArguments,
    runAtLoad: obj.RunAtLoad === true,
    keepAlive: obj.KeepAlive === true || (typeof obj.KeepAlive === 'object' && obj.KeepAlive !== null),
    domain,
  };
}

export async function scanLaunchItems(options: LaunchScanOptions = {}): Promise<LaunchItem[]> {
  const dirs = [...launchDirs(options.home), ...(options.extraDirs ?? [])];
  const items: LaunchItem[] = [];
  for (const { dir, domain } of dirs) {
    let entries: string[];
    try {
      entries = await readdir(dir);
    } catch {
      continue;
    }
    const plists = entries.filter((e) => e.endsWith('.plist'));
    const parsed = await mapLimit(plists, 8, async (entry) => {
      const plistPath = join(dir, entry);
      const json = await plutilToJson(plistPath);
      return parseLaunchPlist(json, plistPath, domain);
    });
    for (const item of parsed) {
      if (item) {
        items.push(item);
      }
    }
  }
  return items;
}
