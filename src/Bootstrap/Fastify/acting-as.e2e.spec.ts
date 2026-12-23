import { createHmac } from 'node:crypto';

import { ExecutionContext } from '@Architecture/Application';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { GetOperationQueryHandler } from '@Contexts/Tracker/Application/Queries/GetOperation/GetOperationQueryHandler';
import { digestOfActing } from '@Contexts/Accounts/Domain/ActingSession/ActingDigest';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * An administrator acts as an account (ADR 125), over HTTP: finds it by its email, starts a session of an hour under its guards
 * (two-factor authentication, a reason, never another administrator, one at a time), and gets a token that is the account's on
 * every route — another context's included — naming the administrator in the execution context and in the operation's record;
 * ending the session, or its hour passing (the server restarted on the same database a day later), refuses the token with 401
 * ActingSessionEnded. The account is emailed once per start, in its language; the audit log keeps each start and end.
 */

type OutgoingEmail = { from: string; to: string; subject: string; text: string; messageId: string };

const ADMIN = 'acting-admin@example.com';
const OTHER_ADMIN = 'acting-other-admin@example.com';
const HOST = 'acting-host@example.com';
const FROM = 'Akoste <akoste@exostic.test>';
const REASON = 'The owner asked us to add the settings to the example listings';
const sent: OutgoingEmail[] = [];

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number, adminEmails = `${ADMIN},${OTHER_ADMIN}`) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails,
    mailFrom: FROM,
    mailer: async email => {
      sent.push(email);
    },
  });
  administrators = administratorSignUp(databaseUrl, `${ADMIN},${OTHER_ADMIN}`);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  await start(0);
});
afterAll(() => app.stop());

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { id: string; status: string; error?: string; subjectId?: string; result?: Record<string, unknown> };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The RFC 6238 code of a base32 secret at the machine's step now, as an authenticator app shows it. */
function codeOf(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const key: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of secret) {
    value = ((value << 5) | alphabet.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      key.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const digest = createHmac('sha1', Buffer.from(key)).update(counter).digest();
  const offset = digest[19] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
}

/** Turns two-factor sign-in on, and answers the caller's new token: every session before ended (ADR 155). */
async function twoFactorOn(token: string): Promise<string> {
  const { secret } = (await (await request('POST', '/accounts/me/2fa', {}, token)).json()) as { secret: string };
  const confirmed = await request('POST', '/accounts/me/2fa/confirm', { code: codeOf(secret) }, token);
  expect(confirmed.status).toBe(200);
  return ((await confirmed.json()) as { token: string }).token;
}

async function draftListing(token: string): Promise<string> {
  const made = await command(
    'POST',
    '/listings',
    {
      title: 'A cabin',
      city: 'Porto',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  return made.result!.id as string;
}

type Started = { id: string; token: string; accountId: string; endsAt: string };

async function startActing(token: string, accountId: string, reason = REASON): Promise<Started> {
  const started = await request('POST', '/admin/acting', { accountId, reason }, token);
  expect(started.status).toBe(201);
  return (await started.json()) as Started;
}

async function refusal(response: Response): Promise<{ status: number; error?: string }> {
  const body = (await response.json()) as { error?: string };
  return { status: response.status, error: body.error };
}

let admin: { token: string; id: string };
let otherAdmin: { token: string; id: string };
let host: { token: string; id: string };

beforeAll(async () => {
  admin = await account(ADMIN, ['traveller']);
  otherAdmin = await account(OTHER_ADMIN, ['traveller']);
  host = await account(HOST, ['host']);
});

describe('GET /admin/accounts?email=', () => {
  it('finds an account by its email for an administrator, and refuses anyone else', async () => {
    const found = await request('GET', `/admin/accounts?email=${encodeURIComponent(HOST)}`, undefined, admin.token);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({
      id: host.id,
      email: HOST,
      roles: ['host'],
      twoFactor: false,
      suspended: false,
      digest: digestOfActing({ accountId: host.id, email: HOST }),
    });

    expect(
      await refusal(await request('GET', `/admin/accounts?email=${encodeURIComponent(HOST)}`, undefined, host.token)),
    ).toEqual({ status: 403, error: 'NotAllowed' });
    expect((await request('GET', `/admin/accounts?email=${encodeURIComponent(HOST)}`)).status).toBe(401);
    expect(
      await refusal(await request('GET', '/admin/accounts?email=nobody%40example.com', undefined, admin.token)),
    ).toEqual({ status: 404, error: 'NotFound' });
    expect((await request('GET', '/admin/accounts', undefined, admin.token)).status).toBe(400);
  });
});

describe('POST /admin/acting', () => {
  it('refuses each guard by its name, at once', async () => {
    expect((await request('POST', '/admin/acting', { accountId: host.id, reason: REASON })).status).toBe(401);
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, host.token)),
    ).toEqual({ status: 403, error: 'NotAllowed' });
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, admin.token)),
    ).toEqual({ status: 422, error: 'ActingNeedsTwoFactor' });

    admin.token = await twoFactorOn(admin.token);

    expect(
      await refusal(
        await request('POST', '/admin/acting', { accountId: host.id, reason: '  too short ' }, admin.token),
      ),
    ).toEqual({ status: 422, error: 'InvalidActingReason' });
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: 'nobody', reason: REASON }, admin.token)),
    ).toEqual({ status: 404, error: 'NotFound' });
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: otherAdmin.id, reason: REASON }, admin.token)),
    ).toEqual({ status: 422, error: 'CannotActAsAnAdministrator' });
    expect((await request('POST', '/admin/acting', { accountId: host.id }, admin.token)).status).toBe(400);
  });

  it('answers a token that is the account’s on another context’s route, naming the administrator, until the session ends', async () => {
    const listingId = await draftListing(host.token);
    // The administrator, as themselves, may not change a listing that is not theirs.
    expect(
      (await command('PUT', `/listings/${listingId}/settings`, { settings: ['seaside'] }, admin.token)).status,
    ).toBe('ERROR');

    const before = Date.now();
    const session = await startActing(admin.token, host.id);
    expect(session).toEqual({
      id: expect.any(String),
      token: expect.any(String),
      accountId: host.id,
      endsAt: expect.any(String),
    });
    const endsIn = Date.parse(session.endsAt) - before;
    expect(endsIn).toBeGreaterThan(59 * 60 * 1000);
    expect(endsIn).toBeLessThanOrEqual(61 * 60 * 1000);
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, admin.token)),
    ).toEqual({ status: 422, error: 'AlreadyActing' });

    // With the session's token, the administrator is the host: the host's account, the host's listing.
    const me = (await (await request('GET', '/accounts/me', undefined, session.token)).json()) as { id: string };
    expect(me.id).toBe(host.id);
    const declared = await command('PUT', `/listings/${listingId}/settings`, { settings: ['seaside'] }, session.token);
    expect(declared.status).toBe('SUCCESS');
    expect(declared.subjectId).toBe(host.id);
    expect(declared).not.toHaveProperty('actingAdministratorId');

    // The execution context named the administrator beside the account, and the operation's record keeps it.
    const record = await app
      .getModule('Tracker')
      .getQuery(GetOperationQueryHandler)
      .handle(
        { id: declared.id },
        new ExecutionContext({
          traceId: 'read',
          auth: { subjectId: host.id, role: 'USER' },
          eventBus: app.getEventBus(),
        }),
      );
    expect(record.data).toMatchObject({ subjectId: host.id, actingAdministratorId: admin.id });

    // The administrator reads their session with their own token or with the session's.
    const view = {
      id: session.id,
      accountId: host.id,
      accountEmail: HOST,
      reason: REASON,
      startedAt: expect.any(String),
      endsAt: session.endsAt,
    };
    expect(await (await request('GET', '/admin/acting/current', undefined, admin.token)).json()).toEqual(view);
    expect(await (await request('GET', '/admin/acting/current', undefined, session.token)).json()).toEqual(view);
    expect((await request('GET', '/admin/acting/current', undefined, otherAdmin.token)).status).toBe(404);

    // Only the administrator who started it ends it.
    expect(
      await refusal(await request('POST', `/admin/acting/${session.id}/end`, undefined, otherAdmin.token)),
    ).toEqual({
      status: 422,
      error: 'NotYourActingSession',
    });
    expect(await refusal(await request('POST', `/admin/acting/${session.id}/end`, undefined, host.token))).toEqual({
      status: 403,
      error: 'NotAllowed',
    });

    const ended = await request('POST', `/admin/acting/${session.id}/end`, undefined, admin.token);
    expect(ended.status).toBe(200);
    expect(await ended.json()).toEqual({ id: session.id, endedAt: expect.any(String) });

    // From then on, the session's token is refused at once, whatever the route.
    for (const response of [
      await request('GET', '/accounts/me', undefined, session.token),
      await request('PUT', `/listings/${listingId}/settings`, { settings: ['city'] }, session.token),
    ]) {
      expect(await refusal(response)).toEqual({ status: 401, error: 'ActingSessionEnded' });
    }
    expect(await refusal(await request('POST', `/admin/acting/${session.id}/end`, undefined, admin.token))).toEqual({
      status: 422,
      error: 'ActingSessionEnded',
    });
    expect((await request('GET', '/admin/acting/current', undefined, admin.token)).status).toBe(404);
  });
});

async function entriesOf(subjectId: string, token: string, action: string) {
  type Entry = { action: string; subjectId: string; adminId: string; note: string | null };
  for (let attempt = 0; attempt < 400; attempt++) {
    const res = await request('GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
    const entries = (await res.json()) as Entry[];
    if (entries.some(each => each.action === action)) return entries;
    await sleep(10);
  }
  throw new Error(`No ${action} entry for ${subjectId}`);
}

describe('Accounts → Backoffice', () => {
  it('writes an entry for each start and each end, found by the account the start answered, the reason as the note', async () => {
    const traveller = await account('acting-audited@example.com', ['traveller']);
    const session = await startActing(admin.token, traveller.id);
    expect((await request('POST', `/admin/acting/${session.id}/end`, undefined, admin.token)).status).toBe(200);

    const entries = await entriesOf(session.accountId, admin.token, 'acting-ended');
    expect(entries.filter(each => each.action.startsWith('acting-'))).toEqual([
      expect.objectContaining({ action: 'acting-started', subjectId: traveller.id, adminId: admin.id, note: REASON }),
      expect.objectContaining({ action: 'acting-ended', subjectId: traveller.id, adminId: admin.id, note: REASON }),
    ]);
  });
});

async function emailsOf(sessionId: string): Promise<OutgoingEmail[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = sent.filter(email => email.messageId.startsWith(`<${sessionId}@`));
    if (mine.length) return mine;
    await sleep(25);
  }
  throw new Error(`No email was sent for the session ${sessionId}`);
}

describe('Accounts → Notifications', () => {
  it('emails the account once per start, in its language, under the id the start answered', async () => {
    const owner = await account('acting-told@example.com', ['host']);
    expect((await command('PUT', '/accounts/me/language', { language: 'fr' }, owner.token)).status).toBe('SUCCESS');

    const session = await startActing(admin.token, owner.id);
    const emails = await emailsOf(session.id);
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('acting-told@example.com');
    expect(emails[0].subject).toBe('Un administrateur d’Akoste agit sur votre compte');
    expect(emails[0].text).toContain('Un administrateur d’Akoste agit sur votre compte du ');
    expect(emails[0].text).toContain(REASON);
    expect(emails[0].text).not.toContain(ADMIN);

    // A second delivery round sends nothing more for this start; a new start is a new email.
    await sleep(1500);
    expect(sent.filter(email => email.messageId.startsWith(`<${session.id}@`))).toHaveLength(1);
    expect((await request('POST', `/admin/acting/${session.id}/end`, undefined, admin.token)).status).toBe(200);
    const again = await startActing(admin.token, owner.id, 'A second look at the settings, at the owner’s request');
    expect(await emailsOf(again.id)).toHaveLength(1);
    expect((await request('POST', `/admin/acting/${again.id}/end`, undefined, admin.token)).status).toBe(200);
  });
});

describe('the hour', () => {
  it('closes the session once it has passed: the token is refused, and the administrator acts as nobody', async () => {
    const session = await startActing(admin.token, host.id);
    expect((await request('GET', '/accounts/me', undefined, session.token)).status).toBe(200);

    // The same application a day later, on the same database: the session's hour has passed.
    await app.stop();
    await start(1);

    expect(await refusal(await request('GET', '/accounts/me', undefined, session.token))).toEqual({
      status: 401,
      error: 'ActingSessionEnded',
    });
    expect((await request('GET', '/accounts/me', undefined, admin.token)).status).toBe(200);
    expect((await request('GET', '/admin/acting/current', undefined, admin.token)).status).toBe(404);
    // A session past its hour is over: it is not ended again, and a new one may start.
    expect(await refusal(await request('POST', `/admin/acting/${session.id}/end`, undefined, admin.token))).toEqual({
      status: 422,
      error: 'ActingSessionEnded',
    });
    const next = await startActing(admin.token, host.id);
    expect((await request('GET', '/accounts/me', undefined, next.token)).status).toBe(200);
  });
});

describe('an administrator no longer listed', () => {
  it('acts as nobody once its address leaves the list: the session it had open is refused, and so is the administration', async () => {
    // The session the hour's test left open is ended first: one at a time.
    const current = await request('GET', '/admin/acting/current', undefined, admin.token);
    if (current.status === 200) {
      const { id } = (await current.json()) as { id: string };
      await request('POST', `/admin/acting/${id}/end`, undefined, admin.token);
    }
    const session = await startActing(admin.token, host.id);
    expect((await request('GET', '/accounts/me', undefined, session.token)).status).toBe(200);

    // The same application, its list of administrators without this one (ADMIN_EMAILS changed, the servers restarted).
    await app.stop();
    await start(1, OTHER_ADMIN);

    expect(await refusal(await request('GET', '/accounts/me', undefined, session.token))).toEqual({
      status: 401,
      error: 'ActingSessionEnded',
    });
    // Its own token still signs it in, as the account it is, with no administrator's right left.
    expect((await request('GET', '/accounts/me', undefined, admin.token)).status).toBe(200);
    expect(
      await refusal(await request('GET', `/admin/accounts?email=${encodeURIComponent(HOST)}`, undefined, admin.token)),
    ).toEqual({ status: 403, error: 'NotAllowed' });
    expect(
      await refusal(await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, admin.token)),
    ).toEqual({ status: 403, error: 'NotAllowed' });
  });
});
