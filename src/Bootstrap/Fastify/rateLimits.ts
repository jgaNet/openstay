import { FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import { FastifyRequest } from 'fastify';

import { RateLimit, RateLimits } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Akoste's limits (ADR 158), per minute: generous for anyone using the site or an assistant, tight where a guess is worth
 * something (a password, a code, a second factor) or a request costs the server or a person (an account made, an email sent).
 * Decided on the path the request asks for, before any route runs, so that the routes say nothing of it.
 *
 * - `default`: 600 a minute, by account for a signed-in caller, by address otherwise;
 * - `sign-in`: 10 a minute by address, the API's and the authorization server's form alike;
 * - `sign-up`, `password-reset`: 10 a minute by address (each may send an email);
 * - `email-code`, `two-factor`: 10 a minute by account (a code guessed is an address verified, a factor turned off);
 * - `upload-link`: 60 a minute by address, on the anonymous photo-upload link;
 * - `oauth-interaction`: 30 a minute by address, on the other pages of the authorization server;
 * - `oauth-token`: 300 a minute by address — an assistant's servers refresh the tokens of every person who uses it from a few
 *   addresses;
 * - `mcp`: 300 a minute by account for a signed-in caller, 120 by address for an anonymous one;
 * - none on the providers' webhooks (`/payments/webhook`, `/channel-manager/webhook`): a provider retries what is refused, and
 *   each is proved by its signature or key.
 */
export const RATE_LIMIT_WINDOW_MS = 60_000;

const DEFAULT: RateLimit = { bucket: 'default', max: 600, byAccount: true };

/** `store`: where the requests are counted, the database's rows in production (ADR 159); none, this process's memory. */
export function akosteRateLimits(apiPrefix: string, store?: FastifyRateLimitStoreCtor): RateLimits {
  const api = `/${apiPrefix}`;
  const exact: Record<string, RateLimit | null> = {
    [`POST ${api}/accounts/login`]: { bucket: 'sign-in', max: 10 },
    [`POST ${api}/accounts`]: { bucket: 'sign-up', max: 10 },
    [`POST ${api}/accounts/password/reset-request`]: { bucket: 'password-reset', max: 10 },
    [`POST ${api}/accounts/password/reset`]: { bucket: 'password-reset', max: 10 },
    [`POST ${api}/accounts/me/email/verify-request`]: { bucket: 'email-code', max: 10, byAccount: true },
    [`POST ${api}/accounts/me/email/verify`]: { bucket: 'email-code', max: 10, byAccount: true },
    [`POST ${api}/accounts/me/2fa`]: { bucket: 'two-factor', max: 10, byAccount: true },
    [`POST ${api}/accounts/me/2fa/confirm`]: { bucket: 'two-factor', max: 10, byAccount: true },
    [`POST ${api}/accounts/me/2fa/disable`]: { bucket: 'two-factor', max: 10, byAccount: true },
    'POST /oauth/token': { bucket: 'oauth-token', max: 300 },
    [`POST ${api}/payments/webhook`]: null,
    [`POST ${api}/channel-manager/webhook`]: null,
    // The orchestrator's probes (ADR 200): asked every few seconds, from the cluster, and never limited.
    'GET /health/live': null,
    'GET /health/ready': null,
  };
  return {
    windowMs: RATE_LIMIT_WINDOW_MS,
    ...(store ? { store } : {}),
    limitOf(request: FastifyRequest): RateLimit | undefined {
      const path = pathOf(request);
      const asked = exact[`${request.method} ${path}`];
      if (asked !== undefined) return asked ?? undefined;
      if (path === '/mcp' && request.method === 'POST')
        return request.auth?.subjectId
          ? { bucket: 'mcp', max: 300, byAccount: true }
          : { bucket: 'mcp-anonymous', max: 120 };
      if (path.startsWith('/oauth/interaction/'))
        return request.method === 'POST' && path.endsWith('/login')
          ? { bucket: 'sign-in', max: 10 }
          : { bucket: 'oauth-interaction', max: 30 };
      if (path.startsWith(`${api}/photo-upload-links/`)) return { bucket: 'upload-link', max: 60 };
      return DEFAULT;
    },
  };
}

/**
 * The path the request asks for, decoded and without its query or a trailing slash, as the router matches it: `/v%31/accounts/login`
 * is limited as `/v1/accounts/login`. A path that does not decode is held as it came.
 */
function pathOf(request: FastifyRequest): string {
  const raw = request.url.split('?')[0];
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    path = raw;
  }
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}
