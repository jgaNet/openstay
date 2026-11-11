import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { Service, serviceAnswering } from '../testing/notification-service';

const PASSWORD = 'correct horse';

interface Account {
  id: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];
const services: Service[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const service of services.splice(0)) {
    await service.close();
  }
});

async function start(options: { notifyUrl?: string; emailCodeTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function serviceFor(answer: (received: number) => 'accept' | 'refuse' | 'silent'): Promise<Service> {
  const service = await serviceAnswering(answer);
  services.push(service);
  return service;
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

async function signUp(app: Application, email: string, roles: string[] = ['traveller']): Promise<Account> {
  const created = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function until(check: () => boolean | Promise<boolean>, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out');
    await pause(20);
  }
}

function pause(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** The code the service received for the `count`-th time, once it has arrived. */
async function codeSent(service: Service, count = 1): Promise<string> {
  await until(() => service.arrivals.length >= count);
  return service.arrivals[count - 1].body.code;
}

async function requestCode(app: Application, account: Account): Promise<number> {
  return (await send(app, 'POST', '/accounts/me/email/verify-request', undefined, account.token)).status;
}

async function verify(app: Application, account: Account, code: string): Promise<number> {
  return (await send(app, 'POST', '/accounts/me/email/verify', { code }, account.token)).status;
}

async function emailVerified(app: Application, account: Account): Promise<boolean> {
  const response = await send(app, 'GET', '/accounts/me', undefined, account.token);
  return ((await response.json()) as { emailVerified: boolean }).emailVerified;
}

/** The wrong code: a six-digit code that is not `code`. */
const wrongThan = (code: string) => (code === '000000' ? '111111' : '000000');

async function noticeRows(): Promise<{ id: string; accepted_at: string | null }[]> {
  const database = await openFixture(databaseUrl);
  return (await database.prepare('SELECT id, accepted_at FROM email_verification_notices').all()) as {
    id: string;
    accepted_at: string | null;
  }[];
}

describe('asking for a code', () => {
  it('sends the account’s email and a six-digit code to the notification service, as a security notice', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');

    expect(await requestCode(app, ada)).toBe(202);
    await until(() => service.arrivals.length === 1);
    const [arrival] = service.arrivals;
    expect(arrival.body).toEqual({
      id: expect.any(String),
      kind: 'email-verification',
      accountId: ada.id,
      email: 'ada@example.com',
      code: expect.stringMatching(/^\d{6}$/),
      lang: 'en',
    });
    await until(async () => (await noticeRows()).every(row => row.accepted_at !== null));
    expect(await noticeRows()).toHaveLength(1);
  });

  it('sends the notice whatever the account’s preferences: its other notices turned off, the code still goes', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    const off = {
      'booking-confirmed': false,
      'booking-requested': false,
      message: false,
    };
    expect((await send(app, 'PUT', '/accounts/me/notices', off, ada.token)).status).toBe(200);

    expect(await requestCode(app, ada)).toBe(202);
    await until(() => service.arrivals.length === 1);
    expect(service.arrivals[0].body.kind).toBe('email-verification');
  });

  it('is sent again, with the same id and body, after a refusal', async () => {
    const service = await serviceFor(received => (received === 0 ? 'refuse' : 'accept'));
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');

    await requestCode(app, ada);
    await until(() => service.arrivals.length === 2);
    const [refused, accepted] = service.arrivals;
    expect(accepted.body).toEqual(refused.body);
    expect(accepted.answered).toBe('accepted');
    await pause(1500);
    expect(service.arrivals).toHaveLength(2);
  });

  it('sends nothing without NOTIFY_URL, and keeps no notice', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    expect(await requestCode(app, ada)).toBe(202);
    expect(await noticeRows()).toHaveLength(0);
  });

  it('gives a new code on each ask, and the earlier one no longer works', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');

    await requestCode(app, ada);
    const first = await codeSent(service, 1);
    await requestCode(app, ada);
    const second = await codeSent(service, 2);

    expect(await verify(app, ada, first)).toBe(422);
    expect(await verify(app, ada, second)).toBe(200);
  });

  it('is refused (409) for an account whose email is already verified', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    expect(await verify(app, ada, await codeSent(service))).toBe(200);

    expect(await requestCode(app, ada)).toBe(409);
    expect(service.arrivals).toHaveLength(1);
  });
});

describe('verifying the email', () => {
  it('verifies the email with the right code, which then shows as verified and is spent', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    expect(await emailVerified(app, ada)).toBe(false);
    await requestCode(app, ada);
    const code = await codeSent(service);

    expect(await verify(app, ada, code)).toBe(200);
    expect(await emailVerified(app, ada)).toBe(true);
    expect(await verify(app, ada, code)).toBe(409);
  });

  it('refuses a wrong code (422), and the right code still works after one wrong', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    const code = await codeSent(service);

    expect(await verify(app, ada, wrongThan(code))).toBe(422);
    expect(await verify(app, ada, code)).toBe(200);
  });

  it('spends the code after five wrong codes: the fifth is refused as wrong, and even the right one is then refused (409)', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    const code = await codeSent(service);

    const answers = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      answers.push(await verify(app, ada, wrongThan(code)));
    }
    expect(answers).toEqual([422, 422, 422, 422, 422]);
    expect(await verify(app, ada, code)).toBe(409);
    expect(await emailVerified(app, ada)).toBe(false);
  });

  it('counts wrong codes sent at the same moment: five of them together spend the code', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    const code = await codeSent(service);

    const answers = await Promise.all(Array.from({ length: 5 }, () => verify(app, ada, wrongThan(code))));
    expect(answers).toEqual([422, 422, 422, 422, 422]);
    expect(await verify(app, ada, code)).toBe(409);
  });

  it('refuses an expired code (409), and the email stays unverified', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url, emailCodeTtlSeconds: 1 });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    const code = await codeSent(service);

    await pause(1100);
    expect(await verify(app, ada, code)).toBe(409);
    expect(await emailVerified(app, ada)).toBe(false);
  });

  it('refuses a code when none was asked for (409)', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    expect(await verify(app, ada, '123456')).toBe(409);
  });

  it('answers 400 for a body without a code', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    expect((await send(app, 'POST', '/accounts/me/email/verify', {}, ada.token)).status).toBe(400);
  });
});

describe('changing the email', () => {
  it('changes the email: the account signs in with the new one only, and its email is no longer verified', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    expect(await verify(app, ada, await codeSent(service))).toBe(200);

    const changed = await send(app, 'PUT', '/accounts/me/email', { email: 'ada.new@example.com' }, ada.token);
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({
      id: ada.id,
      email: 'ada.new@example.com',
      roles: ['traveller'],
      emailVerified: false,
    });
    expect((await send(app, 'POST', '/accounts/login', { email: 'ada@example.com', password: PASSWORD })).status).toBe(
      401,
    );
    expect(
      (await send(app, 'POST', '/accounts/login', { email: 'ada.new@example.com', password: PASSWORD })).status,
    ).toBe(200);
    expect(await emailVerified(app, ada)).toBe(false);
  });

  it('makes a code asked for before the change no longer work', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    const before = await codeSent(service);

    await send(app, 'PUT', '/accounts/me/email', { email: 'ada.new@example.com' }, ada.token);
    expect(await verify(app, ada, before)).toBe(409);
  });

  it('keeps the verification when the email is given unchanged', async () => {
    const service = await serviceFor(() => 'accept');
    const app = await start({ notifyUrl: service.url });
    const ada = await signUp(app, 'ada@example.com');
    await requestCode(app, ada);
    expect(await verify(app, ada, await codeSent(service))).toBe(200);

    const same = await send(app, 'PUT', '/accounts/me/email', { email: ' ada@example.com ' }, ada.token);
    expect(same.status).toBe(200);
    expect(await emailVerified(app, ada)).toBe(true);
  });

  it('refuses an email that does not look like one (422), and changes nothing', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    for (const email of ['ada', 'ada@example', 'ada@@example.com', '']) {
      expect((await send(app, 'PUT', '/accounts/me/email', { email }, ada.token)).status).toBe(422);
    }
    expect((await send(app, 'POST', '/accounts/login', { email: 'ada@example.com', password: PASSWORD })).status).toBe(
      200,
    );
  });

  it('refuses an email used by another account (409), whatever its case', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    await signUp(app, 'bob@example.com', ['host']);

    expect((await send(app, 'PUT', '/accounts/me/email', { email: 'BOB@example.com' }, ada.token)).status).toBe(409);
  });

  it('answers 400 for a body without an email', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    expect((await send(app, 'PUT', '/accounts/me/email', {}, ada.token)).status).toBe(400);
  });
});

describe('who may do it', () => {
  it('answers 401 for each route without a signed-in account', async () => {
    const app = await start();
    await signUp(app, 'ada@example.com');

    expect((await send(app, 'POST', '/accounts/me/email/verify-request')).status).toBe(401);
    expect((await send(app, 'POST', '/accounts/me/email/verify', { code: '123456' })).status).toBe(401);
    expect((await send(app, 'PUT', '/accounts/me/email', { email: 'x@example.com' })).status).toBe(401);
    expect((await send(app, 'POST', '/accounts/me/email/verify-request', undefined, 'not-a-token')).status).toBe(401);
  });
});

describe('the settings and the notice across a restart', () => {
  it('refuses an EMAIL_CODE_TTL_SECONDS that is not a whole number of seconds, at least 1, when the application starts', async () => {
    await expect(createApplication({ databaseUrl, emailCodeTtlSeconds: 0 })).rejects.toThrow(
      'EMAIL_CODE_TTL_SECONDS is a whole number of seconds, at least 1',
    );
    await expect(createApplication({ databaseUrl, emailCodeTtlSeconds: 1.5 })).rejects.toThrow(
      'EMAIL_CODE_TTL_SECONDS is a whole number of seconds, at least 1',
    );
  });

  it('keeps a code notice not yet accepted, and the started application sends it again with the same id and code', async () => {
    let refusing = true;
    const service = await serviceFor(() => (refusing ? 'refuse' : 'accept'));
    const first = await start({ notifyUrl: service.url });
    const ada = await signUp(first, 'ada@example.com');
    await requestCode(first, ada);
    await until(() => service.arrivals.length >= 1);
    await first.stop();
    started.splice(started.indexOf(first), 1);
    const seenBeforeRestart = service.arrivals.length;

    refusing = false;
    await start({ notifyUrl: service.url });
    await until(() => service.arrivals.some(arrival => arrival.answered === 'accepted'));
    const ids = new Set(service.arrivals.map(arrival => arrival.body.id));
    const codes = new Set(service.arrivals.map(arrival => arrival.body.code));
    expect(ids.size).toBe(1);
    expect(codes.size).toBe(1);
    expect(service.arrivals.length).toBeGreaterThan(seenBeforeRestart);
    await until(async () => (await noticeRows()).every(row => row.accepted_at !== null));
  });
});
