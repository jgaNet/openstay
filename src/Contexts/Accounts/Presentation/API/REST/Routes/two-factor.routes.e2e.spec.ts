import { createHmac } from 'node:crypto';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Two-factor sign-in over HTTP (request 77): a secret is asked for and confirmed with a code, ten recovery codes come back, sign-in
 * asks for a second proof, a code and a recovery code are each used once, and turning it off, with the password, spends the recovery
 * codes. Turning it on or off ends every other session and answers the caller's new token; wrong codes and passwords given to it are
 * counted, and five within a quarter of an hour refuse every proof (ADR 155). The codes the
 * test gives are the RFC 6238 codes of the machine's clock, as an authenticator app shows them: computed here, apart from the code
 * under test, so that the test checks it against the standard rather than against itself.
 */
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function codeAt(secret: string, step: number): string {
  const key: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of secret) {
    value = ((value << 5) | BASE32.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      key.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', Buffer.from(key)).update(counter).digest();
  const offset = digest[19] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
}

/** The code of the step now, plus `offset` steps: 0 is the current one, 1 the next. */
const codeOf = (secret: string, offset = 0) => codeAt(secret, Math.floor(Date.now() / 1000 / 30) + offset);

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

const me = async (token: string) =>
  (await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).json() as Promise<{
    id: string;
    twoFactor: boolean;
  }>;

/** Signs up an account and signs in with its password; the token is what a signed-in person sends. */
async function signedIn(email: string): Promise<string> {
  const accepted = await post('/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  const { operationId } = (await accepted.json()) as { operationId: string };
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as { status: string };
    if (record.status === 'SUCCESS') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const login = await post('/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/**
 * Turns two-factor sign-in on for the token's account; answers the secret, the recovery codes, and the caller's new token: every
 * other session ended, the one the token was issued for among them (ADR 155).
 */
async function turnedOn(token: string): Promise<{ secret: string; recoveryCodes: string[]; token: string }> {
  const { secret } = (await (await post('/accounts/me/2fa', {}, token)).json()) as { secret: string };
  const confirmed = await post('/accounts/me/2fa/confirm', { code: codeOf(secret) }, token);
  expect(confirmed.status).toBe(200);
  const answer = (await confirmed.json()) as { recoveryCodes: string[]; token: string };
  return { secret, recoveryCodes: answer.recoveryCodes, token: answer.token };
}

const refusedToken = async (token: string) =>
  (await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).status === 401;

describe('POST /v1/accounts/me/2fa', () => {
  it('refuses a request with no one signed in', async () => {
    expect((await post('/accounts/me/2fa', {})).status).toBe(401);
  });

  it('answers a new base32 secret, and asking again replaces it; the account is not on until confirmed', async () => {
    const token = await signedIn('secret-asked@example.com');
    const first = (await (await post('/accounts/me/2fa', {}, token)).json()) as { secret: string };
    const second = (await (await post('/accounts/me/2fa', {}, token)).json()) as { secret: string };

    expect(first.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(second.secret).not.toBe(first.secret);
    expect((await me(token)).twoFactor).toBe(false);
  });
});

describe('POST /v1/accounts/me/2fa/confirm', () => {
  it('refuses a wrong code and answers the refusal by its rule; the account stays off', async () => {
    const token = await signedIn('wrong-confirm@example.com');
    await post('/accounts/me/2fa', {}, token);

    const wrong = await post('/accounts/me/2fa/confirm', { code: '000000x' }, token);
    expect(wrong.status).toBe(422);
    expect(((await wrong.json()) as { error: string }).error).toBe('WrongTwoFactorCode');
    expect((await me(token)).twoFactor).toBe(false);
  });

  it('answers ten different recovery codes and turns two-factor sign-in on', async () => {
    const token = await signedIn('confirmed@example.com');
    const { recoveryCodes, token: renewed } = await turnedOn(token);

    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    expect((await me(renewed)).twoFactor).toBe(true);
    // Every session from before ends: the caller goes on with the token it was answered (ADR 155).
    expect(await refusedToken(token)).toBe(true);
  });

  it('counts wrong codes, and five within a quarter of an hour refuse even the right one', async () => {
    const token = await signedIn('confirm-guessed@example.com');
    const { secret } = (await (await post('/accounts/me/2fa', {}, token)).json()) as { secret: string };
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await post('/accounts/me/2fa/confirm', { code: '00000' + attempt }, token);
      expect(((await wrong.json()) as { error: string }).error).toBe('WrongTwoFactorCode');
    }

    const right = await post('/accounts/me/2fa/confirm', { code: codeOf(secret) }, token);
    expect(right.status).toBe(422);
    expect(((await right.json()) as { error: string }).error).toBe('TooManyWrongProofs');
    expect((await me(token)).twoFactor).toBe(false);
  });
});

describe('POST /v1/accounts/login with two-factor sign-in on', () => {
  it('asks for a second proof: no token with the right password alone, and a wrong password is refused as one', async () => {
    const token = await signedIn('asks-second@example.com');
    await turnedOn(token);

    const alone = await post('/accounts/login', { email: 'asks-second@example.com', password: 'a-long-password' });
    expect(alone.status).toBe(401);
    expect(await alone.json()).toEqual({ twoFactorRequired: true });

    const wrongPassword = await post('/accounts/login', {
      email: 'asks-second@example.com',
      password: 'not-the-password',
      recoveryCode: 'AAAAAAAAAA',
    });
    expect(wrongPassword.status).toBe(401);
    expect(((await wrongPassword.json()) as { error: string }).error).toBe('SignInRefused');
  });

  it('gives a token for a code once, and refuses the same code and the code of an earlier step afterwards', async () => {
    const email = 'codes-once@example.com';
    const token = await signedIn(email);
    const { secret } = await turnedOn(token);

    // The next step's code is accepted, as the window allows; the step after it is then the last one used.
    const first = await post('/accounts/login', { email, password: 'a-long-password', code: codeOf(secret, 1) });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { token: string }).token).toEqual(expect.any(String));

    const again = await post('/accounts/login', { email, password: 'a-long-password', code: codeOf(secret, 1) });
    expect(again.status).toBe(401);
    expect(await again.json()).toEqual({ twoFactorRequired: true });

    const earlier = await post('/accounts/login', { email, password: 'a-long-password', code: codeOf(secret, 0) });
    expect(earlier.status).toBe(401);
  });

  it('gives a token for an unused recovery code once, in place of a code', async () => {
    const email = 'recovery-login@example.com';
    const token = await signedIn(email);
    const { recoveryCodes } = await turnedOn(token);

    const first = await post('/accounts/login', { email, password: 'a-long-password', recoveryCode: recoveryCodes[0] });
    expect(first.status).toBe(200);

    const spent = await post('/accounts/login', { email, password: 'a-long-password', recoveryCode: recoveryCodes[0] });
    expect(spent.status).toBe(401);
    expect(await spent.json()).toEqual({ twoFactorRequired: true });
  });
});

describe('POST /v1/accounts/login held against guessing (ADR 137)', () => {
  it('refuses an email past five failed passwords as a wrong password, even with the right one, and forgets them on a success', async () => {
    const email = 'guessed-password@example.com';
    await signedIn(email);

    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await post('/accounts/login', { email, password: `guess-${attempt}` });
      expect(wrong.status).toBe(401);
    }
    const right = await post('/accounts/login', { email, password: 'a-long-password' });
    expect(right.status).toBe(401);
    expect(((await right.json()) as { error: string }).error).toBe('SignInRefused');

    // Another email is not held for this one's failures.
    const other = 'not-guessed@example.com';
    await signedIn(other);
    expect((await post('/accounts/login', { email: other, password: 'a-long-password' })).status).toBe(200);
  });

  it('counts second proofs that do not prove the sign-in, not the right password asked for its second proof', async () => {
    const email = 'guessed-code@example.com';
    const token = await signedIn(email);
    const { secret } = await turnedOn(token);

    // Asked for the second proof alone: nothing counted, however many times.
    for (let attempt = 0; attempt < 6; attempt++) {
      const alone = await post('/accounts/login', { email, password: 'a-long-password' });
      expect(await alone.json()).toEqual({ twoFactorRequired: true });
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await post('/accounts/login', {
        email,
        password: 'a-long-password',
        recoveryCode: `WRONG${attempt}`,
      });
      expect(await wrong.json()).toEqual({ twoFactorRequired: true });
    }
    // Past the limit, even the right code is answered as a wrong password, before it is checked: no code is spent.
    const held = await post('/accounts/login', { email, password: 'a-long-password', code: codeOf(secret, 1) });
    expect(held.status).toBe(401);
    expect(((await held.json()) as { error: string }).error).toBe('SignInRefused');
  });
});

describe('POST /v1/accounts/me/2fa/disable', () => {
  it('turns it off with the password and an unused recovery code, and answers the new token: the one from before is refused', async () => {
    const email = 'turned-off@example.com';
    const { recoveryCodes, token } = await turnedOn(await signedIn(email));

    const off = await post(
      '/accounts/me/2fa/disable',
      { password: 'a-long-password', recoveryCode: recoveryCodes[1] },
      token,
    );
    expect(off.status).toBe(200);
    const renewed = ((await off.json()) as { token: string }).token;
    expect((await me(renewed)).twoFactor).toBe(false);
    expect(await refusedToken(token)).toBe(true);

    const login = await post('/accounts/login', { email, password: 'a-long-password' });
    expect(login.status).toBe(200);
  });

  it('asks for the password: none is a refusal of its shape, a wrong one is refused by name, and the code alone does not do', async () => {
    const { secret, token } = await turnedOn(await signedIn('disable-password@example.com'));

    expect((await post('/accounts/me/2fa/disable', { code: codeOf(secret, 1) }, token)).status).toBe(400);
    const wrong = await post('/accounts/me/2fa/disable', { password: 'not-it', code: codeOf(secret, 1) }, token);
    expect(wrong.status).toBe(422);
    expect(((await wrong.json()) as { error: string }).error).toBe('WrongPassword');
    expect((await me(token)).twoFactor).toBe(true);
  });

  it('refuses a wrong code, counts it, and five wrong proofs refuse even the right ones for a quarter of an hour', async () => {
    const { recoveryCodes, token } = await turnedOn(await signedIn('disable-wrong@example.com'));

    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await post('/accounts/me/2fa/disable', { password: 'a-long-password', code: '000000' }, token);
      expect(wrong.status).toBe(422);
      expect(((await wrong.json()) as { error: string }).error).toBe('WrongTwoFactorCode');
    }
    const right = await post(
      '/accounts/me/2fa/disable',
      { password: 'a-long-password', recoveryCode: recoveryCodes[0] },
      token,
    );
    expect(((await right.json()) as { error: string }).error).toBe('TooManyWrongProofs');
    expect((await me(token)).twoFactor).toBe(true);
  });
});
