import { createRemoteJWKSet, jwtVerify, JWTVerifyGetKey } from 'jose';

import { DelegatedClaims, IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';

/** The claims namespace Port Ouvert's post-login Action writes the email under (deployments/auth0, ADR 103's addendum). */
export const DEFAULT_CLAIMS_NAMESPACE = 'https://openstay.app/';

/**
 * The authorization server's tokens, verified by the keys it publishes (ADR 103): the signature against the JWKS, the issuer,
 * the audience (RFC 8707: a token minted for another resource is refused, whoever signed it), the time. The subject is the
 * issuer's user id; the client is `azp` (or `client_id`, RFC 9068); the scopes the `scope` claim; the email and whether the
 * issuer vouches for it are the namespaced claims the provider's Action adds, since an access token carries no email by
 * itself. Whatever fails answers null: the transport then leaves the caller anonymous, and nothing says why to a client.
 *
 * `keys` is the key set; `remote()` builds the one over the issuer's `/.well-known/jwks.json`, cached and refreshed as jose
 * does, and a test gives a local one.
 */
export class JwksDelegatedTokens implements IDelegatedTokens {
  constructor(
    private readonly issuer: string,
    private readonly audience: string,
    private readonly keys: JWTVerifyGetKey,
    private readonly claimsNamespace: string = DEFAULT_CLAIMS_NAMESPACE,
  ) {}

  /** The tokens of the issuer at `issuer` (`https://<tenant>/`), for the resource `audience`. */
  static remote(issuer: string, audience: string, claimsNamespace?: string): JwksDelegatedTokens {
    const keys = createRemoteJWKSet(new URL('.well-known/jwks.json', issuer));
    return new JwksDelegatedTokens(issuer, audience, keys, claimsNamespace);
  }

  async verify(token: string): Promise<DelegatedClaims | null> {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.keys, { issuer: this.issuer, audience: this.audience }));
    } catch {
      return null;
    }
    if (typeof payload.sub !== 'string' || payload.sub === '' || typeof payload.exp !== 'number') return null;

    const email = payload[`${this.claimsNamespace}email`];
    const emailVerified = payload[`${this.claimsNamespace}email_verified`];
    const client = payload.azp ?? payload.client_id;
    return {
      issuer: this.issuer,
      subject: payload.sub,
      email: typeof email === 'string' && email !== '' ? email : null,
      emailVerified: emailVerified === true,
      clientId: typeof client === 'string' ? client : null,
      scopes: typeof payload.scope === 'string' ? payload.scope.split(' ').filter(Boolean) : [],
      expiresAt: new Date(payload.exp * 1000),
      tokenId: typeof payload.jti === 'string' ? payload.jti : null,
    };
  }
}
