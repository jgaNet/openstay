import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';

import { IResult, Result } from '@Architecture/Domain';

import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import { PhotoUnreachable, PhotoUrlNotAllowed } from '@Contexts/Experiences/Application/PhotoExceptions';
import { InvalidPhotoSize } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';

/** The addresses a host name resolves to, for the guard: `dns.lookup` with every address, which the tests replace with a fake. */
export type HostResolver = (hostname: string) => Promise<string[]>;

export interface HttpExperiencePhotoFetcherOptions {
  /** The HTTP client, `fetch` when not given: the tests give a fake, and never the network. */
  fetch?: typeof fetch;
  resolve?: HostResolver;
  /** The deadline of the whole fetch, redirects included: 5 seconds when not given. */
  timeoutMs?: number;
  /** The most bytes read: 10 MB when not given; a body past it is stopped, not read to the end. */
  maxBytes?: number;
  /** The redirects followed, each re-checked: 3 when not given. */
  maxRedirects?: number;
}

const DEFAULT_MAX_BYTES = 10_485_760;

export const systemResolver: HostResolver = async hostname =>
  (await dns.lookup(hostname, { all: true, verbatim: true })).map(each => each.address);

/**
 * What an address holds, fetched with the guards a listing photo's is (the listing-photos storm, ADR 108; copied from Listings' adapter:
 * contexts stay apart): https only; a public host — an address that is loopback, private, link-local, unspecified, multicast or the
 * metadata range is refused, read from the host name resolved before connecting, and again on every redirect; a deadline of a few seconds;
 * ten megabytes at most, the body stopped past it. The type is not read here: the experience reads it from the bytes. The name is the
 * address's last path segment.
 */
export class HttpExperiencePhotoFetcher implements IExperiencePhotoFetcher {
  readonly #fetch: typeof fetch;
  readonly #resolve: HostResolver;
  readonly #timeoutMs: number;
  readonly #maxBytes: number;
  readonly #maxRedirects: number;

  constructor(options: HttpExperiencePhotoFetcherOptions = {}) {
    this.#fetch = options.fetch ?? fetch;
    this.#resolve = options.resolve ?? systemResolver;
    this.#timeoutMs = options.timeoutMs ?? 5000;
    this.#maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.#maxRedirects = options.maxRedirects ?? 3;
  }

  async fetch(address: string): Promise<IResult<{ bytes: Uint8Array; name: string }>> {
    const signal = AbortSignal.timeout(this.#timeoutMs);
    let url = address;
    for (let hop = 0; hop <= this.#maxRedirects; hop++) {
      const allowed = await this.allowed(url, address);
      if (allowed.isFailure()) return allowed;

      let response: Response;
      try {
        response = await this.#fetch(allowed.data.href, { method: 'GET', redirect: 'manual', signal });
      } catch (error) {
        return Result.fail(new PhotoUnreachable(address, error instanceof Error ? error.message : 'no answer'));
      }
      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
        await response.body?.cancel().catch(() => undefined);
        url = new URL(response.headers.get('location')!, allowed.data).href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return Result.fail(new PhotoUnreachable(address, `the address answered ${response.status}`));
      }
      const read = await this.read(response, address, signal);
      if (read.isFailure()) return read;
      return Result.ok({ bytes: read.data, name: nameOf(allowed.data) });
    }
    return Result.fail(new PhotoUnreachable(address, 'too many redirects'));
  }

  /** The address parsed, when it is one Akoste may fetch: https, and a host every address of which is public. */
  private async allowed(url: string, address: string): Promise<IResult<URL>> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return Result.fail(new PhotoUrlNotAllowed(address, 'not an address'));
    }
    if (parsed.protocol !== 'https:') return Result.fail(new PhotoUrlNotAllowed(address, 'not https'));
    if (parsed.username || parsed.password)
      return Result.fail(new PhotoUrlNotAllowed(address, 'credentials in the address'));
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return Result.fail(new PhotoUrlNotAllowed(address, `${hostname} is not a public host`));
    }
    let addresses: string[];
    if (isIP(hostname)) {
      addresses = [hostname];
    } else {
      try {
        addresses = await this.#resolve(hostname);
      } catch {
        return Result.fail(new PhotoUnreachable(address, `${hostname} does not resolve`));
      }
      if (addresses.length === 0) return Result.fail(new PhotoUnreachable(address, `${hostname} does not resolve`));
    }
    const blocked = addresses.find(each => !isPublicAddress(each));
    if (blocked !== undefined) {
      return Result.fail(new PhotoUrlNotAllowed(address, `${hostname} is not a public host (${blocked})`));
    }
    return Result.ok(parsed);
  }

  /**
   * The body, up to the limit: one byte past it stops the read and refuses the file by the size rule (InvalidPhotoSize), which the
   * host answers with another file; sending the same one again would fail the same way.
   */
  private async read(response: Response, address: string, signal: AbortSignal): Promise<IResult<Uint8Array>> {
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > this.#maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return Result.fail(new InvalidPhotoSize(length));
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      if (!response.body) return Result.ok(new Uint8Array(0));
      const reader = response.body.getReader();
      for (;;) {
        if (signal.aborted) throw new Error('the deadline passed');
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > this.#maxBytes) {
          await reader.cancel().catch(() => undefined);
          return Result.fail(new InvalidPhotoSize(total));
        }
        chunks.push(value);
      }
    } catch (error) {
      return Result.fail(new PhotoUnreachable(address, error instanceof Error ? error.message : 'no answer'));
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return Result.ok(bytes);
  }
}

/** The last segment of the path, decoded, or `photo` when the path has none. */
function nameOf(url: URL): string {
  const last = url.pathname.split('/').filter(Boolean).pop();
  if (!last) return 'photo';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/**
 * Whether an IP address is one of the public Internet: not loopback, private, link-local, unspecified, multicast, the carrier-grade NAT
 * range or the cloud metadata range; an IPv4-mapped IPv6 address is judged as the IPv4 it maps.
 */
export function isPublicAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return isPublicV4(address);
  if (kind === 6) return isPublicV6(address);
  return false;
}

function isPublicV4(address: string): boolean {
  const [a, b] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return false; // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 169 && b === 254) return false; // link-local, and the cloud metadata address
  if (a === 172 && b >= 16 && b <= 31) return false; // private
  if (a === 192 && b === 168) return false; // private
  if (a === 192 && b === 0) return false; // IETF assignments, 192.0.0.0/24 and 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a >= 224) return false; // multicast and reserved
  return true;
}

function isPublicV6(address: string): boolean {
  const lower = address.toLowerCase();
  const mapped = lower.match(/^(?:0*:)*ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPublicV4(mapped[1]);
  const expanded = expandV6(lower);
  if (expanded === null) return false;
  if (/^0{32}$/.test(expanded) || /^0{31}1$/.test(expanded)) return false; // unspecified, loopback
  const first = parseInt(expanded.slice(0, 4), 16);
  if ((first & 0xfe00) === 0xfc00) return false; // unique local, fc00::/7
  if ((first & 0xffc0) === 0xfe80) return false; // link-local, fe80::/10
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (expanded.startsWith('00000000000000000000ffff')) return false; // mapped, in another spelling
  if (expanded.startsWith('0064ff9b')) return false; // NAT64, 64:ff9b::/96: a v4 behind it is not checked
  return true;
}

/** The 32 hex digits of an IPv6 address, or null when it cannot be read. */
function expandV6(address: string): string | null {
  const [head, tail = ''] = address.split('::');
  if (address.split('::').length > 2) return null;
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (missing > 0 && !address.includes('::'))) return null;
  const groups = [...left, ...Array<string>(Math.max(missing, 0)).fill('0'), ...right];
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map(group => group.padStart(4, '0')).join('');
}
