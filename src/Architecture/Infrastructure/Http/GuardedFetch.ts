import { isIP, type LookupFunction } from 'node:net';
import { promises as dns } from 'node:dns';

import { Agent, fetch as undiciFetch } from 'undici';

import { isPublicAddress } from './PublicAddresses';

/** The addresses a host name resolves to: `dns.lookup` with every address when not given; the tests give a fake. */
export type HostResolver = (hostname: string) => Promise<string[]>;

export const systemResolver: HostResolver = async hostname =>
  (await dns.lookup(hostname, { all: true, verbatim: true })).map(each => each.address);

/**
 * Why an address gave nothing, in words that never name what is behind it (ADR 157): `notAllowed`, an address the platform does not
 * fetch (not https, credentials in it, a host that is not public — before connecting or at the connection); `unreachable`, no answer,
 * not in time, not a success, or too many redirects; `tooLarge`, a body past the limit, stopped there. The reason is a fixed sentence
 * a person can be shown: it carries no address, no host's resolution and no error of the network.
 */
export type GuardedRefusal = { refused: 'notAllowed' | 'unreachable' | 'tooLarge'; reason: string };

/** What an address answered: its body, up to the limit, the address it was read at after the redirects, and its type. */
export type GuardedBody = { bytes: Uint8Array; url: URL; contentType: string | null };

export interface GuardedFetchOptions {
  /** The HTTP client: the suites give a fake, and never the network; undici's, through the pinned connection, otherwise. */
  fetch?: typeof fetch;
  resolve?: HostResolver;
  /** The deadline of the whole fetch, redirects and body included: 5 seconds when not given. */
  timeoutMs?: number;
  /** The most bytes read: 10 MB when not given; a body past it is stopped, not read to the end. */
  maxBytes?: number;
  /** The redirects followed, each checked again: 3 when not given. */
  maxRedirects?: number;
}

export const NOT_ALLOWED = 'The address is not one the platform fetches: a public https address is.';
const NO_ANSWER = 'The address did not answer.';
const TOO_MANY_REDIRECTS = 'The address answered with too many redirects.';
const TOO_LARGE = 'The address holds more than the platform reads.';

/** The error the pinned connection refuses a host with, recognised in the cause of a failed fetch. */
class AddressNotPublic extends Error {
  readonly code = 'EADDRNOTPUBLIC';
  constructor() {
    super(NOT_ALLOWED);
  }
}

/**
 * The `lookup` a socket connects with (ADR 157): the host name is resolved, every address it resolves to is held to the public rule,
 * and the socket connects only to an address that was checked — a resolver that answers a public address to the check and a private
 * one to the connection (DNS rebinding) is refused at the connection, before a byte is sent.
 */
export function pinnedLookup(resolve: HostResolver): LookupFunction {
  return (hostname, options, callback) => {
    const done = callback as (
      error: NodeJS.ErrnoException | null,
      address: string | { address: string; family: number }[],
      family?: number,
    ) => void;
    resolve(hostname).then(
      addresses => {
        if (addresses.length === 0) {
          const error: NodeJS.ErrnoException = new Error(`getaddrinfo ENOTFOUND ${hostname}`);
          error.code = 'ENOTFOUND';
          return done(error, '');
        }
        if (addresses.some(address => !isPublicAddress(address))) return done(new AddressNotPublic(), '');
        const wanted = options.family === 4 || options.family === 6 ? options.family : 0;
        const checked = addresses
          .map(address => ({ address, family: isIP(address) }))
          .filter(each => wanted === 0 || each.family === wanted);
        if (checked.length === 0) {
          const error: NodeJS.ErrnoException = new Error(`getaddrinfo ENOTFOUND ${hostname}`);
          error.code = 'ENOTFOUND';
          return done(error, '');
        }
        if (options.all) return done(null, checked);
        return done(null, checked[0].address, checked[0].family);
      },
      (error: NodeJS.ErrnoException) => done(error, ''),
    );
  };
}

/**
 * The one fetch of an address a person gave (ADR 157), shared by every context that reads one — a listing's photo, a passport's, an
 * outside calendar, a client's metadata document: https only, no credentials in the address, a host every address of which is public,
 * checked before connecting and again at the connection, which goes to the address checked and no other; each redirect followed by
 * hand and checked the same way; a deadline for the whole; a body read up to a limit and stopped past it. What it refuses is a plain
 * value whose reason names nothing behind the address.
 */
export class GuardedFetch {
  readonly #fetch: typeof fetch;
  readonly #resolve: HostResolver;
  readonly #timeoutMs: number;
  readonly #maxBytes: number;
  readonly #maxRedirects: number;

  constructor(options: GuardedFetchOptions = {}) {
    this.#resolve = options.resolve ?? systemResolver;
    this.#fetch = options.fetch ?? pinnedFetch(this.#resolve);
    this.#timeoutMs = options.timeoutMs ?? 5000;
    this.#maxBytes = options.maxBytes ?? 10_485_760;
    this.#maxRedirects = options.maxRedirects ?? 3;
  }

  /** The body of a `GET` of the address, up to the limit, once a hop answers 2xx; why not, otherwise. */
  async get(address: string, headers: Record<string, string> = {}): Promise<GuardedBody | GuardedRefusal> {
    const signal = AbortSignal.timeout(this.#timeoutMs);
    const answered = await this.follow(address, { method: 'GET', headers, signal }, true);
    if ('refused' in answered) return answered;
    const { response, url } = answered;
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { refused: 'unreachable', reason: `The address answered ${response.status}.` };
    }
    const read = await readCapped(response, this.#maxBytes, signal);
    if ('refused' in read) return read;
    return { bytes: read.bytes, url, contentType: response.headers.get('content-type') };
  }

  /**
   * The guarded fetch in the shape of `fetch`, for a library that takes one (oidc-provider's `fetch`): every hop checked as `get`'s;
   * the redirects followed by hand unless the caller asked for `manual`, which answers the redirect itself; a refusal is thrown, as a
   * fetch that failed. The caller's own `dispatcher` is never used: the connection is the pinned one. The body is the library's to
   * bound (oidc-provider's `fetchResponseBodyLimits`).
   */
  asFetch(): typeof fetch {
    return async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { redirect, ...rest } = init as RequestInit & { dispatcher?: unknown };
      delete rest.dispatcher;
      const signal = rest.signal ?? AbortSignal.timeout(this.#timeoutMs);
      const answered = await this.follow(url, { ...rest, signal }, redirect !== 'manual');
      if ('refused' in answered) throw new TypeError('fetch failed', { cause: new Error(answered.reason) });
      return answered.response;
    };
  }

  /** The answer of the address, each redirect followed and checked when asked; the last hop's response is answered whatever its status. */
  private async follow(
    address: string,
    init: RequestInit,
    followRedirects: boolean,
  ): Promise<{ response: Response; url: URL } | GuardedRefusal> {
    let next = address;
    for (let hop = 0; hop <= this.#maxRedirects; hop++) {
      const allowed = await this.allowed(next);
      if ('refused' in allowed) return allowed;
      let response: Response;
      try {
        response = await this.#fetch(allowed.href, { ...init, redirect: 'manual' });
      } catch (error) {
        return refusalOf(error);
      }
      const location = response.headers.get('location');
      if (followRedirects && response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel().catch(() => undefined);
        try {
          next = new URL(location, allowed).href;
        } catch {
          return { refused: 'notAllowed', reason: NOT_ALLOWED };
        }
        continue;
      }
      return { response, url: allowed };
    }
    return { refused: 'unreachable', reason: TOO_MANY_REDIRECTS };
  }

  /** The address parsed, when it is one the platform may fetch: https, no credentials, and a host every address of which is public. */
  private async allowed(address: string): Promise<URL | GuardedRefusal> {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return { refused: 'notAllowed', reason: NOT_ALLOWED };
    }
    if (url.protocol !== 'https:' || url.username || url.password)
      return { refused: 'notAllowed', reason: NOT_ALLOWED };
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (hostname === 'localhost' || hostname.endsWith('.localhost'))
      return { refused: 'notAllowed', reason: NOT_ALLOWED };
    let addresses: string[];
    if (isIP(hostname)) {
      addresses = [hostname];
    } else {
      try {
        addresses = await this.#resolve(hostname);
      } catch {
        return { refused: 'unreachable', reason: NO_ANSWER };
      }
      if (addresses.length === 0) return { refused: 'unreachable', reason: NO_ANSWER };
    }
    if (addresses.some(each => !isPublicAddress(each))) return { refused: 'notAllowed', reason: NOT_ALLOWED };
    return url;
  }
}

/** undici's fetch through an agent whose sockets connect with the pinned lookup: one agent per resolver, made at the first fetch. */
function pinnedFetch(resolve: HostResolver): typeof fetch {
  let agent: Agent | undefined;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    agent ??= new Agent({ connect: { lookup: pinnedLookup(resolve) } });
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return undiciFetch(url, { ...(init as object), dispatcher: agent } as Parameters<typeof undiciFetch>[1]);
  }) as unknown as typeof fetch;
}

/** A failed fetch as a refusal: the pinned connection's refusal is `notAllowed`; anything else, no answer. */
function refusalOf(error: unknown): GuardedRefusal {
  for (let cause = error; cause; cause = (cause as { cause?: unknown }).cause) {
    if (cause instanceof AddressNotPublic || (cause as { code?: unknown }).code === 'EADDRNOTPUBLIC')
      return { refused: 'notAllowed', reason: NOT_ALLOWED };
    if (typeof cause !== 'object') break;
  }
  return { refused: 'unreachable', reason: NO_ANSWER };
}

/** The body, up to the limit: a declared length past it, or one byte past it while streaming, stops the read. */
async function readCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array } | GuardedRefusal> {
  const length = Number(response.headers.get('content-length'));
  if (response.headers.get('content-length') !== null && Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { refused: 'tooLarge', reason: TOO_LARGE };
  }
  if (!response.body) return { bytes: new Uint8Array(0) };
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      if (signal.aborted) throw new Error('the deadline passed');
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { refused: 'tooLarge', reason: TOO_LARGE };
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { refused: 'unreachable', reason: NO_ANSWER };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { bytes };
}
