import { exportJWK, generateKeyPair, SignJWT } from 'jose';

import { EachDelegatedTokens, OpenStayDelegatedTokens, SESSION_EPOCH_CLAIM } from './OpenStayDelegatedTokens';

/** OpenStay's own access tokens (ADR 137): signed by its key, for its resource, of type `at+jwt`, with the session epoch. */
const ISSUER = 'https://api.openstay.example';
const RESOURCE = 'https://api.openstay.example/mcp';

describe('OpenStayDelegatedTokens', () => {
  let tokens: OpenStayDelegatedTokens;
  let sign: (claims: Record<string, unknown>, header?: Record<string, unknown>, audience?: string) => Promise<string>;
  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
    tokens = new OpenStayDelegatedTokens(() => ISSUER, RESOURCE, {
      keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }],
    });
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

  it('answers null for a token of another type, of another audience, or with no session epoch', async () => {
    expect(await tokens.verify(await sign({}, { typ: 'JWT' }))).toBeNull();
    expect(await tokens.verify(await sign({}, {}, 'https://elsewhere.example'))).toBeNull();
    expect(await tokens.verify(await sign({ [SESSION_EPOCH_CLAIM]: undefined }))).toBeNull();
    expect(await tokens.verify('not-a-token')).toBeNull();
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
