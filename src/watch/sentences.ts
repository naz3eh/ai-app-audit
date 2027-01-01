import type { PathClass } from './classify.js';

export function plural(n: number, word: string, pluralWord?: string): string {
  return n === 1 ? `${n} ${word}` : `${n} ${pluralWord ?? `${word}s`}`;
}

// Headline wording for an agent card. Counts are exact, never invented.
export function headline(fileCount: number, hostCount: number, active: boolean): string {
  if (!active) {
    return 'finished';
  }
  const parts: string[] = [];
  if (fileCount > 0) {
    parts.push(`reading ${plural(fileCount, 'file')}`);
  }
  if (hostCount > 0) {
    parts.push(`talking to ${plural(hostCount, 'host')}`);
  }
  if (parts.length === 0) {
    return 'idle, nothing sensitive open';
  }
  return parts.join(' and ');
}

function shortenHome(path: string, home: string): string {
  if (path === home) {
    return '~';
  }
  if (path.startsWith(`${home}/`)) {
    return `~/${path.slice(home.length + 1)}`;
  }
  return path;
}

export function eventText(
  kind: 'file' | 'network',
  pathClass: PathClass | undefined,
  processName: string,
  target: string,
  home: string,
): string {
  if (kind === 'network') {
    return `${processName} connected to ${target}`;
  }
  const display = shortenHome(target, home);
  if (pathClass === 'project') {
    return `${processName} opened a file in the project`;
  }
  if (pathClass === 'personal') {
    return `${processName} opened ${display}, outside the project`;
  }
  return `${processName} opened ${display}`;
}

export function outsideFileClass(pathClass: PathClass): boolean {
  return pathClass === 'personal' || pathClass === 'secret';
}

// Session receipt for a finished agent. Durations and counts come from the
// recorded activity only.
export function receiptText(params: {
  durationSeconds: number;
  projectName: string;
  projectFileCount: number;
  outsideFiles: string[];
  outsideTotalCount: number;
  hostCount: number;
  home: string;
}): string {
  const minutes = Math.round(params.durationSeconds / 60);
  const duration =
    minutes >= 1 ? plural(minutes, 'minute') : plural(Math.max(1, Math.round(params.durationSeconds)), 'second');
  const parts: string[] = [];
  parts.push(
    `In ${duration} it touched ${plural(params.projectFileCount, 'file')} in ${params.projectName}`,
  );
  if (params.outsideTotalCount === 0) {
    parts.push('and nothing outside it');
  } else {
    const examples = params.outsideFiles
      .slice(0, 3)
      .map((path) => shortenHome(path, params.home));
    const suffix =
      params.outsideTotalCount > examples.length ? ` and ${params.outsideTotalCount - examples.length} more` : '';
    parts.push(
      `and ${plural(params.outsideTotalCount, 'file')} outside it (${examples.join(', ')}${suffix})`,
    );
  }
  parts.push(`and connected to ${plural(params.hostCount, 'host')}`);
  return `${parts.join(', ')}.`;
}

// What to show when TCC data is unreadable: never claim "none".
export function permissionsUnknownLine(): string {
  return 'Permissions unknown (grant Full Disk Access to see them)';
}

// "Can also" line from the host app's granted TCC permissions.
export function canAlsoLine(hostName: string, services: string[]): string | null {
  const phrases: string[] = [];
  const has = (needle: string) => services.some((service) => service.toLowerCase().includes(needle));
  if (has('screen')) {
    phrases.push('see your screen');
  }
  if (has('listen') || has('microphone')) {
    phrases.push('hear your microphone');
  }
  if (has('camera')) {
    phrases.push('use your camera');
  }
  if (has('accessibility') || has('input') || has('postevent')) {
    phrases.push('control your keyboard and mouse');
  }
  if (has('full disk') || has('systempolicyallfiles') || has('allfiles')) {
    phrases.push('read every file you own');
  }
  if (phrases.length === 0) {
    return null;
  }
  const joined =
    phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;
  return `Can also ${joined}, through ${hostName}'s permissions.`;
}
