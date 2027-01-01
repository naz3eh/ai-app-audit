import dns from 'node:dns';

// Reverse DNS with caching and a per-lookup timeout so a slow resolver can
// never stall a tick. All lookups are lazy: nothing resolves until a host is
// actually displayed, and --no-resolve disables this module entirely.
export class Resolver {
  private cache = new Map<string, string | null>();
  private inflight = new Set<string>();
  private readonly timeoutMs: number;

  constructor(timeoutMs = 2000) {
    this.timeoutMs = timeoutMs;
  }

  get(ip: string): string | null {
    const cached = this.cache.get(ip);
    if (cached !== undefined) {
      return cached;
    }
    if (this.inflight.has(ip)) {
      return null;
    }
    this.inflight.add(ip);
    const timer = setTimeout(() => {
      this.inflight.delete(ip);
      if (!this.cache.has(ip)) {
        this.cache.set(ip, null);
      }
    }, this.timeoutMs);
    dns.reverse(ip, (err, hostnames) => {
      clearTimeout(timer);
      this.inflight.delete(ip);
      if (err || hostnames.length === 0) {
        this.cache.set(ip, null);
        return;
      }
      this.cache.set(ip, hostnames[0] ?? null);
    });
    return null;
  }
}

export function isPrivateOrLocalIp(ip: string): boolean {
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') {
    return true;
  }
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) {
    return true;
  }
  if (ip.startsWith('fe80:') || ip.startsWith('fd') || ip === '::') {
    return true;
  }
  return false;
}
