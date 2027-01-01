export interface LsofFileEntry {
  pid: number;
  command: string;
  fd: string;
  type: string;
  path: string;
}

export interface LsofNetEntry {
  pid: number;
  command: string;
  remote: string;
  remoteHost: string;
  remotePort: number;
  local: string;
  transport: string;
}

// Parses lsof -F pcftn output. Each record starts with p<pid> and fields are
// one per line with a single letter prefix. Only regular files, directories
// and the cwd row matter to the watcher; callers filter further.
export function parseLsofFiles(output: string): LsofFileEntry[] {
  const entries: LsofFileEntry[] = [];
  let pid = 0;
  let command = '';
  let fd = '';
  let type = '';
  const flush = (name: string) => {
    if (!pid || !name) {
      return;
    }
    entries.push({ pid, command, fd, type, path: name });
  };
  for (const line of output.split('\n')) {
    if (line.length < 2) {
      continue;
    }
    const tag = line[0];
    const value = line.slice(1);
    switch (tag) {
      case 'p':
        pid = Number(value);
        command = '';
        fd = '';
        type = '';
        break;
      case 'c':
        command = value;
        break;
      case 'f':
        fd = value;
        type = '';
        break;
      case 't':
        type = value;
        break;
      case 'n':
        flush(value);
        fd = '';
        type = '';
        break;
      default:
        break;
    }
  }
  return entries;
}

function splitEndpoint(endpoint: string): { host: string; port: number } | null {
  const idx = endpoint.lastIndexOf(':');
  if (idx < 0) {
    return null;
  }
  const host = endpoint.slice(0, idx).replace(/^\[|\]$/g, '');
  const port = Number(endpoint.slice(idx + 1));
  if (!host || Number.isNaN(port)) {
    return null;
  }
  return { host, port };
}

// Parses lsof -F pcnT output for network entries. The n field holds
// "local->remote" for connected sockets. Endpoints can be hostnames when
// lsof resolves them, but -nP keeps them numeric.
export function parseLsofNet(output: string): LsofNetEntry[] {
  const entries: LsofNetEntry[] = [];
  let pid = 0;
  let command = '';
  let transport = '';
  for (const line of output.split('\n')) {
    if (line.length < 2) {
      continue;
    }
    const tag = line[0];
    const value = line.slice(1);
    switch (tag) {
      case 'p':
        pid = Number(value);
        command = '';
        transport = '';
        break;
      case 'c':
        command = value;
        break;
      case 'T':
        if (value.startsWith('ST=') || value.startsWith('TY=')) {
          transport = value.slice(3);
        }
        break;
      case 'n': {
        const arrow = value.indexOf('->');
        if (arrow < 0 || !pid) {
          break;
        }
        const local = value.slice(0, arrow);
        const remoteRaw = value.slice(arrow + 2);
        const remote = splitEndpoint(remoteRaw);
        if (!remote || remote.host === '*') {
          break;
        }
        entries.push({
          pid,
          command,
          local,
          remote: remoteRaw,
          remoteHost: remote.host,
          remotePort: remote.port,
          transport,
        });
        break;
      }
      default:
        break;
    }
  }
  return entries;
}
