import type { JWK } from 'jose';

/**
 * The keys Port Ouvert's authorization server signs its tokens with (ADR 137), read from configuration (`OAUTH_SIGNING_KEYS`): a
 * JSON Web Key Set, or a list of keys, of EC P-256 private keys, each with its `kid`; the first one signs, the others are
 * published until the last token they signed has expired. A key that is not one is refused at start, so that a deployment with
 * a broken secret does not start rather than issue nothing.
 */
export function signingKeysOf(configuration: string): JWK[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(configuration);
  } catch {
    throw new Error('OAUTH_SIGNING_KEYS is not JSON: a JSON Web Key Set of EC P-256 private keys');
  }
  const keys = Array.isArray(parsed) ? parsed : (parsed as { keys?: unknown })?.keys;
  if (!Array.isArray(keys) || keys.length === 0) throw new Error('OAUTH_SIGNING_KEYS holds no key');
  return keys.map((key, index) => {
    const jwk = key as JWK;
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.d !== 'string' || typeof jwk.kid !== 'string') {
      throw new Error(`OAUTH_SIGNING_KEYS[${index}] is not an EC P-256 private key with a kid`);
    }
    return { ...jwk, alg: 'ES256', use: 'sig' };
  });
}

/** The public half of a key, as the tokens are verified with and the JWKS publishes it. */
export function publicHalf({ kty, crv, x, y, kid, alg, use }: JWK): JWK {
  return { kty, crv, x, y, kid, alg, use };
}
