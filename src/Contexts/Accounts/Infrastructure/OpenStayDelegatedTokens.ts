import { createLocalJWKSet, JSONWebKeySet, jwtVerify, JWTVerifyGetKey } from 'jose';

import { DelegatedClaims, IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';

/** The claim OpenStay's authorization server writes the account's session epoch under, in each access token (ADR 137). */
export const SESSION_EPOCH_CLAIM = 'https://openstay.app/session_epoch';

/**
 * The access tokens OpenStay's own authorization server issues for its MCP resource (ADR 137), verified by the public half of
 * its keys: the signature, the issuer, the audience, the time, and the type RFC 9068 names (`at+jwt`), so that no other token
 * OpenStay signs is taken for one. The subject is the account's id, and the token carries the account's session epoch when
 * the person signed in: the transport compares it with the account's, as it does for the web's tokens (ADR 2). The client is
 * `client_id`; the scopes are the `scope` claim. An access token carries no email: the account is known by its id, and none is
 * linked. Whatever fails answers null.
 */
export class OpenStayDelegatedTokens implements IDelegatedTokens {
  readonly #keys: JWTVerifyGetKey;

  /** `issuer` is a function when the issuer is known only once the server listens (a suite's). */
  constructor(
    private readonly issuer: string | (() => string),
    private readonly audience: string,
    keys: JSONWebKeySet | JWTVerifyGetKey,
  ) {
    this.#keys = typeof keys === 'function' ? keys : createLocalJWKSet(keys);
  }

  async verify(token: string): Promise<DelegatedClaims | null> {
    const issuer = typeof this.issuer === 'function' ? this.issuer() : this.issuer;
    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.#keys, {
        issuer,
        audience: this.audience,
        typ: 'at+jwt',
      }));
    } catch {
      return null;
    }
    const epoch = payload[SESSION_EPOCH_CLAIM];
    if (typeof payload.sub !== 'string' || payload.sub === '' || typeof payload.exp !== 'number') return null;
    if (typeof epoch !== 'number' || !Number.isInteger(epoch)) return null;

    return {
      issuer,
      subject: payload.sub,
      email: null,
      emailVerified: false,
      clientId: typeof payload.client_id === 'string' ? payload.client_id : null,
      scopes: typeof payload.scope === 'string' ? payload.scope.split(' ').filter(Boolean) : [],
      expiresAt: new Date(payload.exp * 1000),
      tokenId: typeof payload.jti === 'string' ? payload.jti : null,
      sessionEpoch: epoch,
    };
  }
}

/**
 * The tokens of several issuers, while both are accepted (ADR 137: OpenStay's own beside the provider's, until the provider is
 * retired): each verifier is asked in turn, and the first that proves the token answers. A token that none proves answers null.
 */
export class EachDelegatedTokens implements IDelegatedTokens {
  readonly #verifiers: IDelegatedTokens[];

  constructor(...verifiers: IDelegatedTokens[]) {
    this.#verifiers = verifiers;
  }

  async verify(token: string): Promise<DelegatedClaims | null> {
    for (const verifier of this.#verifiers) {
      const claims = await verifier.verify(token);
      if (claims) return claims;
    }
    return null;
  }
}
