import { jest } from '@jest/globals';
import { Application, createApplication } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { base32Decode, codeAt } from './totp';

const PASSWORD = 'correct horse';
const STEP_SECONDS = 30;
/** The step the tests start from: a step of the machine's clock, far from the epoch. */
const START = 60_000_000;

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(options: { clockOffsetDays?: number } = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Holds the machine's clock in the middle of `step`, so the codes of the tests are the codes of that step. */
function atStep(step: number): void {
  jest.spyOn(Date, 'now').mockReturnValue(step * STEP_SECONDS * 1000 + 15_000);
}

/** The code the authenticator app shows for `step` of `secret`. */
function codeFor(secret: string, step: number): string {
  return codeAt(base32Decode(secret), step);
}

/** A six-digit code that is not `code`. */
const wrongThan = (code: string) => (code === '000000' ? '111111' : '000000');

interface Account {
  email: string;
  token: string;
}

async function signUp(app: Application, email: string): Promise<Account> {
  const created = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles: ['traveller'] });
  expect(created.status).toBe(201);
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return { email, token: ((await signedIn.json()) as { token: string }).token };
}

async function askForSecret(app: Application, account: Account): Promise<string> {
  const response = await send(app, 'POST', '/accounts/me/2fa', undefined, account.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { secret: string }).secret;
}

/** Turns two-factor sign-in on at `step`: asks for a secret, confirms it with the code of that step. */
async function enable(app: Application, account: Account, step: number) {
  atStep(step);
  const secret = await askForSecret(app, account);
  const confirmed = await send(app, 'POST', '/accounts/me/2fa/confirm', { code: codeFor(secret, step) }, account.token);
  expect(confirmed.status).toBe(200);
  const { recoveryCodes } = (await confirmed.json()) as { recoveryCodes: string[] };
  return { secret, recoveryCodes };
}

/** Signs in at the password and `extra` (a code or a recovery code). */
async function signInWith(app: Application, email: string, extra: { code?: string; recoveryCode?: string } = {}) {
  return send(app, 'POST', '/accounts/login', { email, password: PASSWORD, ...extra });
}

async function tokenFor(app: Application, email: string, extra: { code?: string; recoveryCode?: string }) {
  const response = await signInWith(app, email, extra);
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

async function twoFactorOf(app: Application, account: Account): Promise<boolean> {
  const response = await send(app, 'GET', '/accounts/me', undefined, account.token);
  return ((await response.json()) as { twoFactor: boolean }).twoFactor;
}

describe('asking for a secret', () => {
  it('answers a new secret in base32 with no padding, and two-factor sign-in is not on until it is confirmed', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const secret = await askForSecret(app, ada);

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(await twoFactorOf(app, ada)).toBe(false);
    // Off, so the password alone still signs in.
    expect((await signInWith(app, 'ada@example.com')).status).toBe(200);
  });

  it('answers a different secret each time it is asked for', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    expect(await askForSecret(app, ada)).not.toBe(await askForSecret(app, ada));
  });

  it('replaces the secret asked for before: the earlier one no longer confirms', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    atStep(START);
    const earlier = await askForSecret(app, ada);
    const later = await askForSecret(app, ada);

    const withEarlier = await send(
      app,
      'POST',
      '/accounts/me/2fa/confirm',
      { code: codeFor(earlier, START) },
      ada.token,
    );
    expect(withEarlier.status).toBe(422);
    const withLater = await send(app, 'POST', '/accounts/me/2fa/confirm', { code: codeFor(later, START) }, ada.token);
    expect(withLater.status).toBe(200);
  });

  it('is refused (409) while two-factor sign-in is on, and the secret is kept as it was', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 5);
    const again = await send(app, 'POST', '/accounts/me/2fa', undefined, ada.token);
    expect(again.status).toBe(409);
    expect(await twoFactorOf(app, ada)).toBe(true);
    // The secret the account has is still the one it confirmed.
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 5) })).status).toBe(200);
  });

  it('is refused without a token (401)', async () => {
    const app = await start();
    expect((await send(app, 'POST', '/accounts/me/2fa')).status).toBe(401);
  });
});

describe('confirming', () => {
  it('is refused (409) when no secret is waiting', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    atStep(START);
    const response = await send(app, 'POST', '/accounts/me/2fa/confirm', { code: '123456' }, ada.token);
    expect(response.status).toBe(409);
    expect(await twoFactorOf(app, ada)).toBe(false);
  });

  it('refuses (422) a wrong code, and turns nothing on', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    atStep(START);
    const secret = await askForSecret(app, ada);
    const wrong = wrongThan(codeFor(secret, START));

    const response = await send(app, 'POST', '/accounts/me/2fa/confirm', { code: wrong }, ada.token);
    expect(response.status).toBe(422);
    expect(await twoFactorOf(app, ada)).toBe(false);
  });

  it('with the right code turns it on, and answers ten different recovery codes', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { recoveryCodes } = await enable(app, ada, START);

    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const shown of recoveryCodes) {
      expect(shown).toMatch(/^[0-9a-f]{5}(-[0-9a-f]{5}){3}$/);
    }
    expect(await twoFactorOf(app, ada)).toBe(true);
  });

  it('is refused (409) once two-factor sign-in is on', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);
    atStep(START + 5);
    const response = await send(
      app,
      'POST',
      '/accounts/me/2fa/confirm',
      { code: codeFor(secret, START + 5) },
      ada.token,
    );
    expect(response.status).toBe(409);
  });

  it('uses the code of its step: that code cannot sign in afterwards', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START);
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START) })).status).toBe(401);
  });

  it('is refused without a token (401)', async () => {
    const app = await start();
    expect((await send(app, 'POST', '/accounts/me/2fa/confirm', { code: '123456' })).status).toBe(401);
  });
});

describe('signing in while two-factor sign-in is on', () => {
  it('answers 401 { twoFactorRequired: true } and no token to the right password alone', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    await enable(app, ada, START);
    atStep(START + 2);

    const response = await signInWith(app, 'ada@example.com');
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ twoFactorRequired: true });
  });

  it('answers 401 { twoFactorRequired: true } to the right password with a wrong code', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);
    atStep(START + 2);

    const wrong = await signInWith(app, 'ada@example.com', { code: wrongThan(codeFor(secret, START + 2)) });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ twoFactorRequired: true });
  });

  it('answers the usual 401 to a wrong password, whatever else is given', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);
    atStep(START + 2);

    const wrongPassword = await send(app, 'POST', '/accounts/login', {
      email: 'ada@example.com',
      password: 'not the password',
      code: codeFor(secret, START + 2),
    });
    const plain = await send(app, 'POST', '/accounts/login', {
      email: 'ada@example.com',
      password: 'not the password',
    });
    expect(wrongPassword.status).toBe(401);
    const text = await wrongPassword.text();
    expect(JSON.parse(text)).toEqual({ message: 'the email or the password is wrong' });
    expect(text).toBe(await plain.text());
  });

  it('gives a token for a valid code, and the token reads the account with two-factor sign-in on', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);
    atStep(START + 2);

    const token = await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 2) });
    const me = await send(app, 'GET', '/accounts/me', undefined, token);
    expect(await me.json()).toMatchObject({ email: 'ada@example.com', twoFactor: true });
  });

  it('accepts the code of the step just after, and then not the code of the step before it', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 10);
    await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 11) });
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 9) })).status).toBe(401);
  });

  it('accepts the code of the step just before, and refuses the codes two steps away either side', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 10);
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 8) })).status).toBe(401);
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 12) })).status).toBe(401);
    await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 9) });
  });

  it('gives one token to a code, and refuses it once used, and the code of an earlier step too', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 3);
    await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 3) });
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 3) })).status).toBe(401);

    atStep(START + 4);
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 3) })).status).toBe(401);
    await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 4) });
  });

  it('gives one token when the same code is sent twice at the same moment, to two servers', async () => {
    const first = await start();
    const second = await start();
    const ada = await signUp(first, 'ada@example.com');
    const { secret } = await enable(first, ada, START);

    atStep(START + 3);
    const code = codeFor(secret, START + 3);
    const answers = await Promise.all([
      signInWith(first, 'ada@example.com', { code }),
      signInWith(second, 'ada@example.com', { code }),
    ]);
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 401]);
  });

  it('accepts a recovery code once, in place of a code, and refuses it when it is spent', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { recoveryCodes } = await enable(app, ada, START);
    atStep(START + 5);

    await tokenFor(app, 'ada@example.com', { recoveryCode: recoveryCodes[0] });
    const spent = await signInWith(app, 'ada@example.com', { recoveryCode: recoveryCodes[0] });
    expect(spent.status).toBe(401);
    expect(await spent.json()).toEqual({ twoFactorRequired: true });
    // Another recovery code still works.
    await tokenFor(app, 'ada@example.com', { recoveryCode: recoveryCodes[1] });
  });

  it('takes a recovery code as it is shown, in capitals, too', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { recoveryCodes } = await enable(app, ada, START);
    atStep(START + 5);
    await tokenFor(app, 'ada@example.com', { recoveryCode: recoveryCodes[2].toUpperCase() });
  });

  it('refuses a recovery code that is not one of its own, and a recovery code given as a code', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { recoveryCodes } = await enable(app, ada, START);
    atStep(START + 5);

    const unknown = await signInWith(app, 'ada@example.com', { recoveryCode: 'ffffff-ffffff' });
    expect(unknown.status).toBe(401);
    const asCode = await signInWith(app, 'ada@example.com', { code: recoveryCodes[3] });
    expect(asCode.status).toBe(401);
    expect(await asCode.json()).toEqual({ twoFactorRequired: true });
  });
});

describe('turning it off', () => {
  it('with a code, the password alone signs in again, and the recovery codes are spent', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret, recoveryCodes } = await enable(app, ada, START);

    atStep(START + 6);
    const off = await send(app, 'POST', '/accounts/me/2fa/disable', { code: codeFor(secret, START + 6) }, ada.token);
    expect(off.status).toBe(200);
    expect(await twoFactorOf(app, ada)).toBe(false);
    expect((await signInWith(app, 'ada@example.com')).status).toBe(200);
    // A recovery code of the turned-off set does not sign in: it was spent with it.
    atStep(START + 7);
    await enable(app, ada, START + 7);
    const oldCode = await signInWith(app, 'ada@example.com', { recoveryCode: recoveryCodes[0] });
    expect(oldCode.status).toBe(401);
  });

  it('with an unused recovery code, it is turned off', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { recoveryCodes } = await enable(app, ada, START);

    const off = await send(app, 'POST', '/accounts/me/2fa/disable', { recoveryCode: recoveryCodes[4] }, ada.token);
    expect(off.status).toBe(200);
    expect(await twoFactorOf(app, ada)).toBe(false);
    expect((await signInWith(app, 'ada@example.com')).status).toBe(200);
  });

  it('turning it on again gives a new secret and ten new recovery codes, none of the old ones', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const first = await enable(app, ada, START);

    atStep(START + 6);
    await send(app, 'POST', '/accounts/me/2fa/disable', { code: codeFor(first.secret, START + 6) }, ada.token);
    const second = await enable(app, ada, START + 7);

    expect(second.secret).not.toBe(first.secret);
    expect(second.recoveryCodes).toHaveLength(10);
    expect(second.recoveryCodes.some(code => first.recoveryCodes.includes(code))).toBe(false);
    atStep(START + 9);
    expect((await signInWith(app, 'ada@example.com', { recoveryCode: first.recoveryCodes[0] })).status).toBe(401);
    await tokenFor(app, 'ada@example.com', { recoveryCode: second.recoveryCodes[0] });
  });

  it('refuses a wrong code (422), and it stays on', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 6);
    const wrong = await send(
      app,
      'POST',
      '/accounts/me/2fa/disable',
      { code: wrongThan(codeFor(secret, START + 6)) },
      ada.token,
    );
    expect(wrong.status).toBe(422);
    expect(await twoFactorOf(app, ada)).toBe(true);
  });

  it('refuses (422) a body with neither a code nor a recovery code, or with both', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const { secret, recoveryCodes } = await enable(app, ada, START);
    atStep(START + 6);

    expect((await send(app, 'POST', '/accounts/me/2fa/disable', {}, ada.token)).status).toBe(422);
    const both = await send(
      app,
      'POST',
      '/accounts/me/2fa/disable',
      { code: codeFor(secret, START + 6), recoveryCode: recoveryCodes[0] },
      ada.token,
    );
    expect(both.status).toBe(422);
    expect(await twoFactorOf(app, ada)).toBe(true);
  });

  it('is refused (409) while it is off, and without a token (401)', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    atStep(START);
    expect((await send(app, 'POST', '/accounts/me/2fa/disable', { code: '123456' }, ada.token)).status).toBe(409);
    expect((await send(app, 'POST', '/accounts/me/2fa/disable', { code: '123456' })).status).toBe(401);
  });
});

describe('tokens', () => {
  it('given before two-factor sign-in was turned on or off still work', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const before = ada.token;

    const { secret } = await enable(app, ada, START);
    expect(await twoFactorOf(app, { ...ada, token: before })).toBe(true);

    atStep(START + 6);
    await send(app, 'POST', '/accounts/me/2fa/disable', { code: codeFor(secret, START + 6) }, before);
    expect(await twoFactorOf(app, { ...ada, token: before })).toBe(false);
  });
});

describe('the machine clock', () => {
  it('sets the codes, not the OpenStay clock: a code of the clock moved by CLOCK_OFFSET_DAYS is refused', async () => {
    const app = await start({ clockOffsetDays: 3 });
    const ada = await signUp(app, 'ada@example.com');
    const { secret } = await enable(app, ada, START);

    atStep(START + 2);
    const movedDays = (3 * 86_400) / STEP_SECONDS;
    expect((await signInWith(app, 'ada@example.com', { code: codeFor(secret, START + 2 + movedDays) })).status).toBe(
      401,
    );
    await tokenFor(app, 'ada@example.com', { code: codeFor(secret, START + 2) });
  });
});

describe('closing the account', () => {
  it('clears its secret and its recovery codes', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    await enable(app, ada, START);

    atStep(START + 6);
    expect((await send(app, 'POST', '/accounts/me/close', undefined, ada.token)).status).toBe(200);

    const database = await openFixture(databaseUrl);
    const row = (await database
      .prepare('SELECT two_factor_secret FROM accounts WHERE email_key LIKE ?')
      .get<{ two_factor_secret: string | null }>('closed:%'))!;
    expect(row.two_factor_secret).toBeNull();
    const codes = await database
      .prepare('SELECT COUNT(*) AS count FROM two_factor_recovery_codes')
      .get<{ count: number }>();
    expect(codes!.count).toBe(0);
  });
});
