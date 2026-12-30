import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { plutilToJson, asObject, asString } from './plist.js';
import { lookupKnownApp } from './known-apps.js';
import { mapLimit, tokens } from './util.js';
import type { InstalledApp, Helper } from './types.js';

const HEURISTIC_TOKENS = new Set(['ai', 'gpt', 'llm', 'copilot', 'whisper', 'agent']);
const MODEL_EXTENSIONS = ['.gguf', '.mlmodelc', '.onnx'];

export interface ScanOptions {
  roots?: string[];
  scanHelpers?: boolean;
}

export function defaultRoots(): string[] {
  return ['/Applications', join(homedir(), 'Applications')];
}

async function listAppBundles(root: string): Promise<string[]> {
  const bundles: string[] = [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return bundles;
  }
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.name.endsWith('.app')) {
      bundles.push(full);
    } else if (entry.isDirectory() && !entry.isSymbolicLink()) {
      let nested;
      try {
        nested = await readdir(full, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const sub of nested) {
        if (sub.name.endsWith('.app')) {
          bundles.push(join(full, sub.name));
        }
      }
    }
  }
  return bundles;
}

export function parseInfoPlist(plist: unknown): {
  bundleId?: string;
  name?: string;
  version?: string;
} {
  const obj = asObject(plist);
  if (!obj) {
    return {};
  }
  const out: { bundleId?: string; name?: string; version?: string } = {};
  const bundleId = asString(obj.CFBundleIdentifier);
  const display = asString(obj.CFBundleDisplayName);
  const name = asString(obj.CFBundleName);
  const version = asString(obj.CFBundleShortVersionString) ?? asString(obj.CFBundleVersion);
  if (bundleId) {
    out.bundleId = bundleId;
  }
  const resolvedName = display ?? name;
  if (resolvedName) {
    out.name = resolvedName;
  }
  if (version) {
    out.version = version;
  }
  return out;
}

export function heuristicMatches(bundleId: string, name: string): string[] {
  const reasons: string[] = [];
  const idTokens = new Set(tokens(bundleId));
  const nameTokens = new Set(tokens(name));
  for (const token of HEURISTIC_TOKENS) {
    if (idTokens.has(token)) {
      reasons.push(`bundle id contains "${token}"`);
    } else if (nameTokens.has(token)) {
      reasons.push(`name contains "${token}"`);
    }
  }
  return reasons;
}

async function hasModelFiles(appPath: string): Promise<boolean> {
  const resources = join(appPath, 'Contents', 'Resources');
  let level1;
  try {
    level1 = await readdir(resources, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of level1) {
    if (MODEL_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      return true;
    }
    if (entry.isDirectory()) {
      let level2;
      try {
        level2 = await readdir(join(resources, entry.name), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const sub of level2) {
        if (MODEL_EXTENSIONS.some((ext) => sub.name.endsWith(ext))) {
          return true;
        }
      }
    }
  }
  return false;
}

async function listDirSafe(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

export async function scanHelpers(appPath: string): Promise<Helper[]> {
  const helpers: Helper[] = [];
  const spots: Array<{ dir: string; kind: Helper['kind'] }> = [
    { dir: join(appPath, 'Contents', 'Library', 'LoginItems'), kind: 'login-item' },
    { dir: join(appPath, 'Contents', 'Library', 'LaunchServices'), kind: 'launch-service' },
  ];
  for (const spot of spots) {
    const entries = await listDirSafe(spot.dir);
    for (const entry of entries) {
      if (entry.startsWith('.')) {
        continue;
      }
      helpers.push({
        kind: spot.kind,
        name: entry.replace(/\.app$/, ''),
        path: join(spot.dir, entry),
      });
    }
  }
  return helpers;
}

export async function scanInstalledApps(options: ScanOptions = {}): Promise<InstalledApp[]> {
  const roots = options.roots ?? defaultRoots();
  const scanHelpersEnabled = options.scanHelpers ?? true;
  const bundlePaths = new Set<string>();
  for (const root of roots) {
    for (const bundle of await listAppBundles(root)) {
      bundlePaths.add(bundle);
    }
  }

  const apps = await mapLimit([...bundlePaths], 12, async (appPath): Promise<InstalledApp | null> => {
    const plist = await plutilToJson(join(appPath, 'Contents', 'Info.plist'));
    const info = parseInfoPlist(plist);
    if (!info.bundleId) {
      return null;
    }
    const fileName = appPath.split('/').pop() ?? appPath;
    const name = info.name ?? fileName.replace(/\.app$/, '');
    const known = lookupKnownApp(info.bundleId);
    const helpers = scanHelpersEnabled ? await scanHelpers(appPath) : [];

    if (known) {
      return {
        name,
        bundleId: info.bundleId,
        path: appPath,
        version: info.version,
        tag: known.tag,
        heuristic: false,
        heuristicReasons: [],
        helpers,
      };
    }

    const reasons = heuristicMatches(info.bundleId, name);
    if (await hasModelFiles(appPath)) {
      reasons.push('bundles model files');
    }
    if (reasons.length > 0) {
      return {
        name,
        bundleId: info.bundleId,
        path: appPath,
        version: info.version,
        heuristic: true,
        heuristicReasons: reasons,
        helpers,
      };
    }
    return null;
  });

  const found = apps.filter((a): a is InstalledApp => a !== null);
  found.sort((a, b) => a.name.localeCompare(b.name));
  return found;
}
