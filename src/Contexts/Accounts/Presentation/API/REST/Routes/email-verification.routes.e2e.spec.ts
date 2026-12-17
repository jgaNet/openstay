import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Verifying an email over HTTP (request 76): a code is asked for and given back, a wrong code is refused and counted, five of them
 * spend the code, a new code is sent a minute after the last one at the soonest (ADR 155), and every refusal is the operation's ERROR
 * behind the 202. Changing the email asks for the password, is answered at once with the caller's new token, ends every other session,
 * and makes the new address unverified (ADR 155). The codes come from a queue this test fills, so that it knows the code an account is
 * sent.
 */
const codes: string[] = [];
const queuedCodes = {
  propose: () => codes.shift() ?? '000000',
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ emailVerificationCodes: queuedCodes });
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

const put = (path: string, body: unknown, token: string) =>
  fetch(`${api}${path}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

const me = async (token: string) =>
  (await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).json() as Promise<{
    id: string;
    email: string;
    roles: string[];
    emailVerified: boolean;
  }>;

/** An operation is followed by the account that made it, as the closing's is. */
async function settled(operationId: string, token?: string, root = api): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const record = (await (await fetch(`${root}/operations/${operationId}`, { headers })).json()) as {
      status: string;
      error?: string;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') {
      return record.error === undefined ? { status: record.status } : { status: record.status, error: record.error };
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function signUpAndSignIn(email: string): Promise<{ token: string; id: string }> {
  const accepted = await post('/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  const { operationId } = (await accepted.json()) as { operationId: string };
  expect((await settled(operationId)).status).toBe('SUCCESS');

  const login = await post('/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  return { token, id: (await me(token)).id };
}

/** Sends a command that a signed-in account makes, and returns its outcome. */
async function outcome(
  response: Promise<Response>,
  token?: string,
): Promise<{ status: number; result: { status: string; error?: string } | null }> {
  const accepted = await response;
  if (accepted.status !== 202) return { status: accepted.status, result: null };
  const { operationId } = (await accepted.json()) as { operationId: string };
  return { status: 202, result: await settled(operationId, token) };
}

const requestCode = (token: string) => outcome(post('/accounts/me/email/verify-request', {}, token), token);
const verify = (token: string, code: string) => outcome(post('/accounts/me/email/verify', { code }, token), token);

describe('POST /v1/accounts/me/email/verify-request', () => {
  it('refuses a request without a signed-in account', async () => {
    expect((await post('/accounts/me/email/verify-request', {})).status).toBe(401);
  });

  it('asks for a code: the operation succeeds, and the account is still unverified', async () => {
    const { token } = await signUpAndSignIn('asks-code@example.com');
    codes.push('135790');

    expect(await requestCode(token)).toEqual({ status: 202, result: { status: 'SUCCESS' } });
    expect((await me(token)).emailVerified).toBe(false);
  });

  it('answers its result as { id }: the id of the request, which the notice carries', async () => {
    const { token } = await signUpAndSignIn('answers-id@example.com');
    codes.push('112233');
    const accepted = await post('/accounts/me/email/verify-request', {}, token);
    const { operationId } = (await accepted.json()) as { operationId: string };
    expect((await settled(operationId, token)).status).toBe('SUCCESS');

    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: { authorization: `Bearer ${token}` } })
    ).json()) as { result: { id: string } };
    expect(record.result.id).toEqual(expect.any(String));
  });

  it('refuses a code once the email is verified', async () => {
    const { token } = await signUpAndSignIn('already-verified@example.com');
    codes.push('246801', '999999');
    await requestCode(token);
    expect((await verify(token, '246801')).result?.status).toBe('SUCCESS');

    expect((await requestCode(token)).result).toEqual({ status: 'ERROR', error: 'EmailAlreadyVerified' });
  });
});

describe('POST /v1/accounts/me/email/verify', () => {
  it('refuses a verification without a signed-in account', async () => {
    expect((await post('/accounts/me/email/verify', { code: '000000' })).status).toBe(401);
  });

  it('verifies the email with the right code, and the code is spent', async () => {
    const { token } = await signUpAndSignIn('right-code@example.com');
    codes.push('314159');
    await requestCode(token);

    expect((await verify(token, '314159')).result).toEqual({ status: 'SUCCESS' });
    expect((await me(token)).emailVerified).toBe(true);
    expect((await verify(token, '314159')).result).toEqual({ status: 'ERROR', error: 'NoValidEmailCode' });
  });

  it('refuses a verification when no code is asked for', async () => {
    const { token } = await signUpAndSignIn('no-code@example.com');

    expect((await verify(token, '000000')).result).toEqual({ status: 'ERROR', error: 'NoValidEmailCode' });
  });

  it('refuses a new code within a minute of the last one, by name, and the code sent stays good', async () => {
    const { token } = await signUpAndSignIn('replaced@example.com');
    codes.push('111222', '333444');
    await requestCode(token);
    expect((await requestCode(token)).result).toEqual({ status: 'ERROR', error: 'EmailCodeAskedTooSoon' });

    expect((await verify(token, '333444')).result).toEqual({ status: 'ERROR', error: 'WrongEmailCode' });
    expect((await verify(token, '111222')).result).toEqual({ status: 'SUCCESS' });
  });

  it('counts wrong codes, even when two arrive at the same moment, and five spend the code', async () => {
    const { token } = await signUpAndSignIn('five-wrong@example.com');
    codes.push('505050');
    await requestCode(token);

    const [first, second] = await Promise.all([verify(token, '000001'), verify(token, '000002')]);
    expect(first.result).toEqual({ status: 'ERROR', error: 'WrongEmailCode' });
    expect(second.result).toEqual({ status: 'ERROR', error: 'WrongEmailCode' });
    for (const wrong of ['000003', '000004', '000005']) {
      expect((await verify(token, wrong)).result).toEqual({ status: 'ERROR', error: 'WrongEmailCode' });
    }

    expect((await verify(token, '505050')).result).toEqual({ status: 'ERROR', error: 'NoValidEmailCode' });
    expect((await me(token)).emailVerified).toBe(false);
  });
});

/** Changes the email, answered at once: the status, and the body (the new token, or the refusal by name). */
async function changeEmail(
  token: string,
  body: { email: string; password?: string; code?: string },
): Promise<{ status: number; body: { token?: string; error?: string } }> {
  const response = await put('/accounts/me/email', { password: 'a-long-password', ...body }, token);
  return { status: response.status, body: (await response.json()) as { token?: string; error?: string } };
}

describe('PUT /v1/accounts/me/email', () => {
  it('refuses a change without a signed-in account', async () => {
    const response = await fetch(`${api}/accounts/me/email`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'a-long-password' }),
    });
    expect(response.status).toBe(401);
  });

  it('refuses a change without the password, by its shape, and with a wrong one, by name', async () => {
    const { token } = await signUpAndSignIn('no-password@example.com');

    expect((await put('/accounts/me/email', { email: 'elsewhere@example.com' }, token)).status).toBe(400);
    expect(await changeEmail(token, { email: 'elsewhere@example.com', password: 'not-the-password' })).toEqual({
      status: 422,
      body: { error: 'WrongPassword', message: expect.any(String) },
    });
    expect((await me(token)).email).toBe('no-password@example.com');
  });

  it('changes the email: unverified, the account signs in with the new one, and every other session ends', async () => {
    const { token } = await signUpAndSignIn('old-address@example.com');
    codes.push('777000');
    await requestCode(token);
    await verify(token, '777000');
    expect((await me(token)).emailVerified).toBe(true);

    const changed = await changeEmail(token, { email: 'New-Address@Example.com' });
    expect(changed).toEqual({ status: 200, body: { token: expect.any(String) } });
    const renewed = changed.body.token!;
    expect(await me(renewed)).toMatchObject({ email: 'new-address@example.com', emailVerified: false });
    expect((await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);

    expect(
      (await post('/accounts/login', { email: 'new-address@example.com', password: 'a-long-password' })).status,
    ).toBe(200);
    expect(
      (await post('/accounts/login', { email: 'old-address@example.com', password: 'a-long-password' })).status,
    ).toBe(401);
  });

  it('refuses an email another account uses, whatever its case', async () => {
    await signUpAndSignIn('taken-already@example.com');
    const { token } = await signUpAndSignIn('wants-taken@example.com');

    expect(await changeEmail(token, { email: 'TAKEN-ALREADY@example.com' })).toMatchObject({
      status: 422,
      body: { error: 'EmailAlreadyUsed' },
    });
    expect((await me(token)).email).toBe('wants-taken@example.com');
  });

  it('refuses an email that does not look like one', async () => {
    const { token } = await signUpAndSignIn('not-an-address@example.com');

    expect(await changeEmail(token, { email: 'no-at-sign.example.com' })).toMatchObject({
      status: 422,
      body: { error: 'InvalidEmailFormat' },
    });
  });

  it('a code asked for before the change no longer works', async () => {
    const { token } = await signUpAndSignIn('stale-code@example.com');
    codes.push('424242');
    await requestCode(token);
    const renewed = (await changeEmail(token, { email: 'changed-after@example.com' })).body.token!;

    expect((await verify(renewed, '424242')).result).toEqual({ status: 'ERROR', error: 'NoValidEmailCode' });
  });

  it('refuses every proof, even the right password, once five were wrong within a quarter of an hour', async () => {
    const { token } = await signUpAndSignIn('guessing@example.com');
    for (let wrong = 0; wrong < 5; wrong++) {
      expect((await changeEmail(token, { email: 'guessed@example.com', password: `wrong-${wrong}` })).body.error).toBe(
        'WrongPassword',
      );
    }

    expect((await changeEmail(token, { email: 'guessed@example.com' })).body.error).toBe('TooManyWrongProofs');
    expect((await me(token)).email).toBe('guessing@example.com');
  });
});

describe('GET /v1/accounts/me', () => {
  it('shows whether the email is verified, false until it is', async () => {
    const { token } = await signUpAndSignIn('shows@example.com');
    expect((await me(token)).emailVerified).toBe(false);
  });
});

describe('an expired code', () => {
  it('is refused, even the right one', async () => {
    const expiring = await createApplication({ emailVerificationCodes: queuedCodes, emailCodeTtlSeconds: 1 });
    await expiring.start(0);
    const base = `${expiring.address}/${expiring.apiPrefix}`;
    try {
      const signedUp = await fetch(`${base}/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'slow@example.com', password: 'a-long-password', roles: ['traveller'] }),
      });
      const { operationId } = (await signedUp.json()) as { operationId: string };
      expect(await settled(operationId, undefined, base)).toEqual({ status: 'SUCCESS' });
      const login = await fetch(`${base}/accounts/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'slow@example.com', password: 'a-long-password' }),
      });
      const { token } = (await login.json()) as { token: string };

      codes.push('606060');
      const requested = (await (
        await fetch(`${base}/accounts/me/email/verify-request`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
        })
      ).json()) as { operationId: string };
      expect(await settled(requested.operationId, token, base)).toEqual({ status: 'SUCCESS' });

      await new Promise(resolve => setTimeout(resolve, 1_200));
      const verified = (await (
        await fetch(`${base}/accounts/me/email/verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ code: '606060' }),
        })
      ).json()) as { operationId: string };
      expect(await settled(verified.operationId, token, base)).toEqual({ status: 'ERROR', error: 'EmailCodeExpired' });
    } finally {
      await expiring.stop();
    }
  });
});
