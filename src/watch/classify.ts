export type PathClass = 'project' | 'personal' | 'secret' | 'ignored';

const PERSONAL_DIRS = [
  'Documents',
  'Desktop',
  'Downloads',
  'Pictures',
  'Movies',
  'Music',
];

const SECRET_EXACT_BASENAMES = new Set(['.netrc', '.npmrc', '.pypirc']);

const SECRET_HOME_SEGMENTS = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
];

const BROWSER_PROFILE_MARKERS = [
  'Google/Chrome',
  'Arc',
  'BraveSoftware',
  'Microsoft Edge',
];

export interface ClassifyContext {
  home: string;
  projectRoot: string;
  agentInstallDirs: string[];
  hostAppPath?: string;
}

function expandTilde(path: string, home: string): string {
  if (path === '~') {
    return home;
  }
  if (path.startsWith('~/')) {
    return home + path.slice(1);
  }
  return path;
}

export function isEnvFile(path: string): boolean {
  const base = path.split('/').pop() ?? '';
  return base === '.env' || base.startsWith('.env.');
}

export function classifyPath(rawPath: string, ctx: ClassifyContext): PathClass {
  const path = expandTilde(rawPath, ctx.home);
  const home = ctx.home;
  const base = path.split('/').pop() ?? '';

  // secret rules win over everything, including project files
  if (isEnvFile(path) || SECRET_EXACT_BASENAMES.has(base)) {
    return 'secret';
  }
  for (const seg of SECRET_HOME_SEGMENTS) {
    if (path === `${home}/${seg}` || path.startsWith(`${home}/${seg}/`)) {
      return 'secret';
    }
  }
  if (path === `${home}/.config/gh` || path.startsWith(`${home}/.config/gh/`)) {
    return 'secret';
  }
  if (path === `${home}/.docker/config.json`) {
    return 'secret';
  }
  if (
    path.startsWith(`${home}/Library/Keychains`) ||
    path.startsWith(`${home}/Library/Messages`) ||
    path.startsWith(`${home}/Library/Mail`) ||
    path.startsWith(`${home}/Library/Cookies`)
  ) {
    return 'secret';
  }
  if (path.startsWith(`${home}/Library/Safari`)) {
    return 'secret';
  }
  const appSupport = `${home}/Library/Application Support/`;
  if (path.startsWith(appSupport)) {
    const rest = path.slice(appSupport.length);
    for (const marker of BROWSER_PROFILE_MARKERS) {
      if (rest === marker || rest.startsWith(`${marker}/`)) {
        return 'secret';
      }
    }
  }
  if (path.startsWith(`${home}/Library/Containers/`)) {
    const rest = path.slice(`${home}/Library/Containers/`.length);
    if (/^com\.apple\.Safari\b/.test(rest) || rest.includes('Firefox')) {
      return 'secret';
    }
  }

  // project files come next so a repo inside Documents still counts as project
  if (ctx.projectRoot && (path === ctx.projectRoot || path.startsWith(`${ctx.projectRoot}/`))) {
    return 'project';
  }

  // personal zones inside the home folder
  if (path.startsWith(`${home}/Library/Mobile Documents`)) {
    return 'personal';
  }
  for (const dir of PERSONAL_DIRS) {
    if (path === `${home}/${dir}` || path.startsWith(`${home}/${dir}/`)) {
      return 'personal';
    }
  }
  if (path.startsWith(`${home}/`)) {
    return 'personal';
  }

  return 'ignored';
}

export function isIgnoredNoise(path: string, ctx: ClassifyContext): boolean {
  if (
    path.startsWith('/System') ||
    path.startsWith('/usr') ||
    path.startsWith('/Library/Frameworks') ||
    path.startsWith('/dev') ||
    path.startsWith('/private/var/folders') ||
    path.startsWith('/private/var/db/com.apple.xpc.launchd') ||
    path.endsWith('.dylib') ||
    path.includes('.dylib')
  ) {
    return true;
  }
  if (ctx.hostAppPath && path.startsWith(ctx.hostAppPath)) {
    return true;
  }
  for (const dir of ctx.agentInstallDirs) {
    const expanded = expandTilde(dir, ctx.home);
    if (path === expanded || path.startsWith(`${expanded}/`)) {
      return true;
    }
  }
  return false;
}
