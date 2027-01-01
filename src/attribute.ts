import type { InstalledApp } from './types.js';

function vendorPrefix(bundleId: string): string | null {
  const parts = bundleId.split('.');
  if (parts.length >= 3) {
    return `${parts[0]}.${parts[1]}.`;
  }
  if (parts.length === 2) {
    return `${parts[0]}.`;
  }
  return null;
}

// Generic second labels shared by many unrelated apps. Vendor prefixes built on
// these would misattribute rows, so they only match exact or direct-prefix rows.
const GENERIC_VENDORS = new Set(['com.electron.', 'com.github.', 'org.electron.']);

// Shared updater infrastructure used by every app of a vendor, not by one AI
// app. Vendor-prefix matches on these are noise, so they never attribute.
const SHARED_INFRASTRUCTURE = [
  'com.google.keystone',
  'com.google.GoogleUpdater',
  'com.microsoft.autoupdate',
  'com.microsoft.update',
];

export function isSharedInfrastructure(client: string): boolean {
  const lower = client.toLowerCase();
  return SHARED_INFRASTRUCTURE.some((prefix) => lower.startsWith(prefix.toLowerCase()));
}

export function attributeClient(
  client: string,
  clientType: 0 | 1,
  apps: InstalledApp[],
): InstalledApp | null {
  if (clientType === 1 || client.startsWith('/')) {
    return attributePath(client, apps);
  }

  if (isSharedInfrastructure(client)) {
    return null;
  }

  const exact = apps.find((a) => a.bundleId === client);
  if (exact) {
    return exact;
  }

  let longest: InstalledApp | null = null;
  for (const app of apps) {
    if (client.startsWith(`${app.bundleId}.`)) {
      if (!longest || app.bundleId.length > longest.bundleId.length) {
        longest = app;
      }
    }
  }
  if (longest) {
    return longest;
  }

  const vendorMatches = new Map<string, InstalledApp[]>();
  for (const app of apps) {
    const prefix = vendorPrefix(app.bundleId);
    if (!prefix || GENERIC_VENDORS.has(prefix)) {
      continue;
    }
    if (client.startsWith(prefix)) {
      const list = vendorMatches.get(prefix) ?? [];
      list.push(app);
      vendorMatches.set(prefix, list);
    }
  }
  let best: InstalledApp | null = null;
  let bestLength = 0;
  let ambiguous = false;
  for (const [prefix, list] of vendorMatches) {
    const unique = [...new Set(list)];
    if (unique.length === 1 && prefix.length > bestLength) {
      best = unique[0] ?? null;
      bestLength = prefix.length;
      ambiguous = false;
    } else if (unique.length > 1 && prefix.length >= bestLength) {
      ambiguous = true;
    }
  }
  if (ambiguous) {
    return null;
  }
  return best;
}

export function attributePath(path: string, apps: InstalledApp[]): InstalledApp | null {
  let best: InstalledApp | null = null;
  for (const app of apps) {
    const prefix = `${app.path}/`;
    if (path.startsWith(prefix)) {
      if (!best || app.path.length > best.path.length) {
        best = app;
      }
    }
  }
  return best;
}

export function buildClientFilter(apps: InstalledApp[]): (client: string, clientType: 0 | 1) => boolean {
  return (client, clientType) => attributeClient(client, clientType, apps) !== null;
}
