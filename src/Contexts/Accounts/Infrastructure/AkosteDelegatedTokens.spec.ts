import { exportJWK, generateKeyPair, SignJWT } from 'jose';

import { EachDelegatedTokens, GRANT_CLAIM, AkosteDelegatedTokens, SESSION_EPOCH_CLAIM } from './AkosteDelegatedTokens';

/** Akoste's own access tokens (ADR 137): signed by its key, for its resource, of type `at+jwt`, with the session epoch. */
const ISSUER = 'https://api.akoste.example';
const RESOURCE = 'https://api.akoste.example/mcp';

describe('AkosteDelegatedTokens', () => {
  let tokens: AkosteDelegatedTokens;
  let keys: { keys: Record<string, unknown>[] };
  let sign: (claims: Record<string, unknown>, header?: Record<string, unknown>, audience?: string) => Promise<string>;
  let signedAt: (issuedAt: number, expiresAt: number) => Promise<string>;
  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
    signedAt = (issuedAt, expiresAt) =>
      new SignJWT({ client_id: 'client-1', scope: 'profile:read', [SESSION_EPOCH_CLAIM]: 3 })
        .setProtectedHeader({ alg: 'ES256', kid: 'k1', typ: 'at+jwt' })
        .setIssuer(ISSUER)
        .setAudience(RESOURCE)
        .setSubject('account-1')
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .setJti('jti-expired')
        .sign(privateKey);
    keys = { keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] };
    tokens = new AkosteDelegatedTokens(() => ISSUER, RESOURCE, keys as never);
    sign = (claims, header = {}, audience = RESOURCE) =>
      new SignJWT({ client_id: 'client-1', scope: 'profile:read booking:read', [SESSION_EPOCH_CLAIM]: 3, ...claims })
        .setProtectedHeader({ alg: 'ES256', kid: 'k1', typ: 'at+jwt', ...header })
        .setIssuer(ISSUER)
        .setAudience(audience)
        .setSubject('account-1')
        .setIssuedAt()
        .setExpirationTime('1h')
        .setJti('jti-1')
        .sign(privateKey);
  });

  it('answers the account, the client, the scopes and the session epoch of a token it issued', async () => {
    expect(await tokens.verify(await sign({}))).toMatchObject({
      issuer: ISSUER,
      subject: 'account-1',
      email: null,
      clientId: 'client-1',
      scopes: ['profile:read', 'booking:read'],
      tokenId: 'jti-1',
      sessionEpoch: 3,
    });
  });

  it('answers null for a token past its expiry, however well signed (hardening PR 17)', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect(await tokens.verify(await signedAt(now - 2 * 3600, now - 3600))).toBeNull();
    expect(await tokens.verify(await signedAt(now - 3600, now - 1))).toBeNull();
    expect(await tokens.verify(await signedAt(now - 60, now + 3600))).toMatchObject({ subject: 'account-1' });
  });

  it('answers null for a token of another type, of another audience, or with no session epoch', async () => {
    expect(await tokens.verify(await sign({}, { typ: 'JWT' }))).toBeNull();
    expect(await tokens.verify(await sign({}, {}, 'https://elsewhere.example'))).toBeNull();
    expect(await tokens.verify(await sign({ [SESSION_EPOCH_CLAIM]: undefined }))).toBeNull();
    expect(await tokens.verify('not-a-token')).toBeNull();
  });

  it('holds a token that names its grant to that grant: once forgotten on a revocation, the token proves nothing', async () => {
    const standing = new Set(['grant-1']);
    const held = new AkosteDelegatedTokens(
      () => ISSUER,
      RESOURCE,
      keys as never,
      async id => standing.has(id),
    );

    expect(await held.verify(await sign({ [GRANT_CLAIM]: 'grant-1' }))).toMatchObject({ subject: 'account-1' });
    expect(await held.verify(await sign({ [GRANT_CLAIM]: 'grant-2' }))).toBeNull();
    expect(await held.verify(await sign({ [GRANT_CLAIM]: 42 }))).toBeNull();
    // A token issued before the grant was written into tokens is held to its time alone.
    expect(await held.verify(await sign({}))).toMatchObject({ subject: 'account-1' });
  });

  it('is asked beside the provider’s while both are accepted: the first that proves the token answers', async () => {
    const provider = {
      verify: async (token: string) => (token === 'provider-token' ? ({ issuer: 'p' } as never) : null),
    };
    const each = new EachDelegatedTokens(tokens, provider);
    expect((await each.verify(await sign({})))?.issuer).toBe(ISSUER);
    expect((await each.verify('provider-token'))?.issuer).toBe('p');
    expect(await each.verify('nobody')).toBeNull();
  });
});
