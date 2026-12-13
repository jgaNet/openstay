import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';

import { JwksDelegatedTokens } from './JwksDelegatedTokens';

/**
 * The adapter accepts a token the issuer signed for Port Ouvert's resource and nothing else (ADR 103): another key, another issuer,
 * another audience or a past expiry answer null; the claims are read as Auth0 writes them (ADR 103's addendum).
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const AUDIENCE = 'https://api.openstay.example/mcp';

let signer: CryptoKey;
let tokens: JwksDelegatedTokens;
let strangerSigner: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  signer = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  tokens = new JwksDelegatedTokens(ISSUER, AUDIENCE, createLocalJWKSet({ keys: [jwk] }));
  strangerSigner = (await generateKeyPair('RS256')).privateKey;
});

function token(
  claims: Record<string, unknown>,
  { issuer = ISSUER, audience = AUDIENCE, key = signer, expiresIn = '1h' } = {},
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1', typ: 'at+jwt' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .setJti('jti-1')
    .sign(key);
}

const auth0Claims = {
  sub: 'auth0|6500',
  azp: 'client-1',
  scope: 'booking:read booking:write',
  'https://openstay.app/email': 'ana@example.com',
  'https://openstay.app/email_verified': true,
};

describe('JwksDelegatedTokens', () => {
  it('reads the subject, the client, the scopes, the email and its verification from a token the issuer signed', async () => {
    const claims = await tokens.verify(await token(auth0Claims));

    expect(claims).toMatchObject({
      issuer: ISSUER,
      subject: 'auth0|6500',
      email: 'ana@example.com',
      emailVerified: true,
      clientId: 'client-1',
      scopes: ['booking:read', 'booking:write'],
      tokenId: 'jti-1',
    });
    expect(claims!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('carries no email, and does not vouch, when the token says nothing of it', async () => {
    const claims = await tokens.verify(await token({ sub: 'auth0|1', client_id: 'client-2' }));
    expect(claims).toMatchObject({
      email: null,
      emailVerified: false,
      clientId: 'client-2',
      scopes: [],
      tokenId: 'jti-1',
    });
  });

  it('refuses a token another key signed, for another issuer, for another audience, or expired', async () => {
    expect(await tokens.verify(await token(auth0Claims, { key: strangerSigner }))).toBeNull();
    expect(await tokens.verify(await token(auth0Claims, { issuer: 'https://other.example/' }))).toBeNull();
    expect(await tokens.verify(await token(auth0Claims, { audience: 'https://api.other.example/' }))).toBeNull();
    expect(await tokens.verify(await token(auth0Claims, { expiresIn: '-1h' }))).toBeNull();
    expect(await tokens.verify('not.a.token')).toBeNull();
    expect(await tokens.verify('')).toBeNull();
  });
});
