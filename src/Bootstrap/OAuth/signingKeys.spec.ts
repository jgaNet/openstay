import { exportJWK, generateKeyPair } from 'jose';

import { publicHalf, signingKeysOf } from './signingKeys';

describe('The keys Port Ouvert signs its tokens with, from configuration (ADR 137)', () => {
  it('reads a key set or a list of EC P-256 private keys, each with its kid, and publishes their public half', async () => {
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    const jwk = { ...(await exportJWK(privateKey)), kid: 'k1' };
    for (const configuration of [JSON.stringify({ keys: [jwk] }), JSON.stringify([jwk])]) {
      const [key] = signingKeysOf(configuration);
      expect(key).toMatchObject({ kid: 'k1', alg: 'ES256', use: 'sig', d: jwk.d });
      expect(publicHalf(key)).not.toHaveProperty('d');
      expect(publicHalf(key)).toMatchObject({ kid: 'k1', kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y });
    }
  });

  it('refuses at start what is not such a key, so that a broken secret is seen', async () => {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const rsa = { ...(await exportJWK(privateKey)), kid: 'r1' };
    expect(() => signingKeysOf('not json')).toThrow('OAUTH_SIGNING_KEYS is not JSON');
    expect(() => signingKeysOf('{"keys":[]}')).toThrow('holds no key');
    expect(() => signingKeysOf(JSON.stringify([rsa]))).toThrow('is not an EC P-256 private key');
    const { publicKey } = await generateKeyPair('ES256', { extractable: true });
    const publicOnly = { ...(await exportJWK(publicKey)), kid: 'p1' };
    expect(() => signingKeysOf(JSON.stringify([publicOnly]))).toThrow('is not an EC P-256 private key');
  });
});
