import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const DISALLOWED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

function isDisallowedIpv4Int(ipInt: number): boolean {
  const a = (ipInt >>> 24) & 0xff;
  const b = (ipInt >>> 16) & 0xff;
  const c = (ipInt >>> 8) & 0xff;

  // 0.0.0.0/8 ("this network")
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-local / Cloud metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) and 240.0.0.0/4 (Reserved / Broadcast)
  if (a >= 224) return true;

  return false;
}

function parseIpv6Hextets(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0];
  if (!withoutZone) return null;

  const doubleColonParts = withoutZone.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        // Embedded IPv4 must be the final token
        if (i !== tokens.length - 1) return null;
        const v4 = ipv4ToInt(tok);
        if (v4 === null) return null;
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  const left = parseSide(doubleColonParts[0]);
  if (left === null) return null;

  if (doubleColonParts.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSide(doubleColonParts[1]);
  if (right === null) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isDisallowedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(cleaned);
  if (version === 4) {
    const v4 = ipv4ToInt(cleaned);
    return v4 === null ? true : isDisallowedIpv4Int(v4);
  }
  if (version === 6) {
    const h = parseIpv6Hextets(cleaned);
    if (!h) return true;

    const allZero = h.every((x) => x === 0);
    if (allZero) return true; // ::

    const isLoopback =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0 && h[6] === 0 && h[7] === 1;
    if (isLoopback) return true; // ::1

    // ::ffff:0:0/96 (IPv4-mapped) or ::/96 (IPv4-compatible)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && (h[5] === 0xffff || h[5] === 0)) {
      const embeddedV4 = ((h[6] << 16) | h[7]) >>> 0;
      return isDisallowedIpv4Int(embeddedV4);
    }

    // 64:ff9b::/96 or 64:ff9b:1::/48 (NAT64)
    if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
    // 100::/64 (Discard-only)
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
    // 2001:db8::/32 (Documentation)
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
    // fc00::/7 (Unique Local Address)
    if ((h[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local)
    if ((h[0] & 0xffc0) === 0xfe80) return true;
    // fec0::/10 (Deprecated site-local)
    if ((h[0] & 0xffc0) === 0xfec0) return true;
    // ff00::/8 (Multicast)
    if ((h[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (DISALLOWED_HOSTNAMES.has(lower)) return true;
  if (
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localdomain')
  ) {
    return true;
  }
  const stripped = lower.replace(/^\[|\]$/g, '').split('%')[0];
  if (net.isIP(stripped) !== 0) {
    return isDisallowedIp(stripped);
  }
  return false;
}

export interface SsrfValidatedTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

export function validateExternalUrlSyntax(
  rawUrl: string,
  options?: { allowHttp?: boolean }
): { valid: true; url: URL } | { valid: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, error: 'Malformed logo URL.' };
  }

  const allowHttp = options?.allowHttp ?? false;
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return {
      valid: false,
      error: allowHttp
        ? 'Logo URL must use http:// or https://.'
        : 'External logo URLs must use https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Logo URL must not contain embedded credentials.' };
  }

  if (isDisallowedHostname(parsed.hostname)) {
    return { valid: false, error: 'Logo URL cannot target loopback, private, or internal addresses.' };
  }

  return { valid: true, url: parsed };
}

export async function resolveAndValidatePublicHost(
  url: URL
): Promise<{ valid: true; target: SsrfValidatedTarget } | { valid: false; error: string }> {
  const host = url.hostname.replace(/^\[|\]$/g, '').split('%')[0];
  const literalVersion = net.isIP(host);
  if (literalVersion === 4 || literalVersion === 6) {
    if (isDisallowedIp(host)) {
      return { valid: false, error: 'Logo URL cannot target loopback, private, or internal IP addresses.' };
    }
    return { valid: true, target: { url, address: host, family: literalVersion } };
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    return { valid: false, error: 'Unable to resolve external logo hostname.' };
  }

  if (!addresses || addresses.length === 0) {
    return { valid: false, error: 'External logo hostname did not resolve to any address.' };
  }

  for (const entry of addresses) {
    if (isDisallowedIp(entry.address)) {
      return {
        valid: false,
        error: 'External logo URL resolved to a disallowed private, loopback, or link-local IP.',
      };
    }
  }

  const first = addresses[0];
  return {
    valid: true,
    target: {
      url,
      address: first.address,
      family: first.family === 6 ? 6 : 4,
    },
  };
}

export async function ssrfSafeFetchBuffer(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    allowHttp?: boolean;
  }
): Promise<Buffer | null> {
  const timeoutMs = options?.timeoutMs ?? 2500;
  const maxBytes = options?.maxBytes ?? 2 * 1024 * 1024;
  const syntax = validateExternalUrlSyntax(rawUrl, { allowHttp: options?.allowHttp ?? false });
  if (!syntax.valid) return null;

  const resolved = await resolveAndValidatePublicHost(syntax.url);
  if (!resolved.valid) return null;

  const { url, address, family } = resolved.target;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;

  return new Promise<Buffer | null>((resolve) => {
    let settled = false;
    const finish = (val: Buffer | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          Host: url.host,
          Accept: 'image/png,image/jpeg,image/webp,image/svg+xml,*/*;q=0.1',
          'User-Agent': 'ChronosAI-ExportFetcher/1.0',
        },
        lookup: ((_hostname: string, opts: { all?: boolean }, cb: (err: NodeJS.ErrnoException | null, address: unknown, family?: number) => void) => {
          if (opts?.all) {
            cb(null, [{ address, family }]);
          } else {
            cb(null, address, family);
          }
        }) as net.LookupFunction,
        ...(isHttps ? { servername: url.hostname } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Refuse redirects (3xx) and non-2xx responses to prevent redirect-based SSRF
        if (status < 200 || status >= 300) {
          res.resume();
          finish(null);
          return;
        }

        const contentType = String(res.headers['content-type'] || '').toLowerCase();
        if (contentType && !contentType.startsWith('image/')) {
          res.resume();
          finish(null);
          return;
        }

        const contentLengthHeader = res.headers['content-length'];
        if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
          res.resume();
          finish(null);
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            finish(null);
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => finish(Buffer.concat(chunks)));
        res.on('error', () => finish(null));
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish(null);
    });
    req.on('error', () => finish(null));
    req.end();
  });
}
