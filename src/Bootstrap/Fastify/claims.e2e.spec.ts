import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * A claim after a stay (request 71): the stay takes place once its check-out passed, the claim is opened by one side and answered by the
 * other, and an administrator decides it once, which the audit log keeps. The servers are restarted on the same database with a later
 * `CLOCK_OFFSET_DAYS`, which is how a stay becomes one that took place, and then one whose claim window has closed.
 */
const ADMIN = 'claims-admin@example.com';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/**
 * A command of this context, answered as request 1 says: 200 with its result when it succeeded, or a refusal at once, named by its rule.
 * It is read as the operation's outcome, so the tests read one shape for both.
 */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { status: 'SUCCESS', result: payload as { id: string } };
  return { status: 'ERROR', error: payload.error as string };
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
}

const DESCRIPTION = 'The living room window was broken when we arrived.';
const ANSWER = 'We replaced the window on the second day.';
const NOTE = 'The host answered and the window was replaced.';

describe('Accounts → Support', () => {
  it('the traveller opens, the host answers once, and the administrator Accounts made decides once', async () => {
    await start(0);
    const host = await account('claims-host-1@example.com', ['host']);
    const traveller = await account('claims-traveller-1@example.com', ['traveller']);
    const stranger = await account('claims-stranger-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    // On day +4 the stay took place and its claim window is open.
    await start(4);
    const opened = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 5000, description: DESCRIPTION },
      traveller.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;

    expect(
      (await act('POST', `/bookings/${bookingId}/claims`, { amount: 1, description: 'Again' }, traveller.token)).error,
    ).toBe('ClaimAlreadyOpen');
    expect(
      (await act('POST', `/bookings/${bookingId}/claims`, { amount: 1, description: 'Mine' }, stranger.token)).error,
    ).toBe('NotFound');
    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, traveller.token)).error).toBe(
      'NotTheOtherSide',
    );

    const seen = (await (await request('GET', `/claims/${claimId}`, undefined, host.token)).json()) as Record<
      string,
      unknown
    >;
    expect(seen).toMatchObject({
      id: claimId,
      bookingId,
      openedBy: 'traveller',
      amount: 5000,
      description: DESCRIPTION,
      answer: null,
      status: 'open',
      decision: null,
    });
    expect((await request('GET', `/claims/${claimId}`, undefined, stranger.token)).status).toBe(404);
    expect((await request('GET', `/claims/${claimId}`)).status).toBe(401);

    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, host.token)).status).toBe('SUCCESS');
    expect((await act('POST', `/claims/${claimId}/answer`, { text: 'Again' }, host.token)).error).toBe(
      'ClaimAlreadyAnswered',
    );
    expect(
      ((await (await request('GET', `/claims/${claimId}`, undefined, traveller.token)).json()) as { status: string })
        .status,
    ).toBe('answered');

    // Only an administrator decides; anyone else is refused at once.
    expect(
      (await request('POST', `/admin/claims/${claimId}/decide`, { outcome: 'traveller', note: NOTE }, traveller.token))
        .status,
    ).toBe(403);
    expect((await (await request('GET', '/admin/claims', undefined, traveller.token)).status) as number).toBe(403);

    const queue = (await (await request('GET', '/admin/claims', undefined, admin.token)).json()) as { id: string }[];
    expect(queue.map(each => each.id)).toEqual([claimId]);

    const decided = await act(
      'POST',
      `/admin/claims/${claimId}/decide`,
      { outcome: 'traveller', note: NOTE },
      admin.token,
    );
    expect(decided.status).toBe('SUCCESS');
    expect(
      (await act('POST', `/admin/claims/${claimId}/decide`, { outcome: 'host', note: NOTE }, admin.token)).error,
    ).toBe('ClaimAlreadyDecided');

    const after = (await (await request('GET', `/claims/${claimId}`, undefined, traveller.token)).json()) as {
      status: string;
      decision: { outcome: string; note: string } | null;
      answer: { by: string } | null;
    };
    expect(after.status).toBe('decided');
    expect(after.decision).toMatchObject({ outcome: 'traveller', note: NOTE });
    expect(after.answer?.by).toBe(host.id);
    expect(await (await request('GET', '/admin/claims', undefined, admin.token)).json()).toEqual([]);

    const list = (await (await request('GET', `/bookings/${bookingId}/claims`, undefined, host.token)).json()) as {
      id: string;
    }[];
    expect(list.map(each => each.id)).toEqual([claimId]);
    expect((await request('GET', `/bookings/${bookingId}/claims`, undefined, stranger.token)).status).toBe(404);
  });
});

describe('Booking → Support', () => {
  it('the host side opens a claim, a second one waits for the first to be decided, and a refusal is named by its rule', async () => {
    await start(0);
    const host = await account('claims-host-2@example.com', ['host']);
    const traveller = await account('claims-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    // A claim's amount is in the booking's currency, which Booking states (feature 87).
    expect(await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()).toMatchObject({
      id: bookingId,
      currency: 'EUR',
    });
    await app.stop();

    await start(4);
    const tooSoon = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 0, description: DESCRIPTION },
      host.token,
    );
    expect(tooSoon.error).toBe('InvalidClaimAmount');
    const blank = await act('POST', `/bookings/${bookingId}/claims`, { amount: 100, description: '   ' }, host.token);
    expect(blank.error).toBe('InvalidClaimDescription');
    expect((await request('POST', `/bookings/${bookingId}/claims`, { amount: 100 }, host.token)).status).toBe(400);

    const opened = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 100, description: DESCRIPTION },
      host.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;
    const view = (await (await request('GET', `/claims/${claimId}`, undefined, traveller.token)).json()) as {
      openedBy: string;
    };
    expect(view.openedBy).toBe('host');

    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, host.token)).error).toBe(
      'NotTheOtherSide',
    );
    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, traveller.token)).status).toBe('SUCCESS');
    expect(
      (await act('POST', `/bookings/${bookingId}/claims`, { amount: 100, description: DESCRIPTION }, host.token)).error,
    ).toBe('ClaimAlreadyOpen');

    expect(
      (await act('POST', `/admin/claims/${claimId}/decide`, { outcome: 'rejected', note: NOTE }, admin.token)).status,
    ).toBe('SUCCESS');
    const again = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 200, description: DESCRIPTION },
      host.token,
    );
    expect(again.status).toBe('SUCCESS');
    expect(again.result!.id).not.toBe(claimId);
  });

  it('a stay that has not checked out is refused, and a claim outside its window is refused', async () => {
    await start(0);
    const host = await account('claims-host-3@example.com', ['host']);
    const traveller = await account('claims-traveller-3@example.com', ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(0);
    const notYet = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 100, description: DESCRIPTION },
      traveller.token,
    );
    expect(notYet.error).toBe('StayDidNotTakePlace');
    await app.stop();

    await start(20);
    const closed = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 100, description: DESCRIPTION },
      traveller.token,
    );
    expect(closed.error).toBe('ClaimWindowClosed');
  });
});

describe('Support → Backoffice', () => {
  it('writes the entry of a claim decided, found by the claim id the opening answered', async () => {
    await start(0);
    const host = await account('claims-host-4@example.com', ['host']);
    const traveller = await account('claims-traveller-4@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(4);
    const opened = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 300, description: DESCRIPTION },
      traveller.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;
    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, host.token)).status).toBe('SUCCESS');
    expect(
      (await act('POST', `/admin/claims/${claimId}/decide`, { outcome: 'host', note: NOTE }, admin.token)).status,
    ).toBe('SUCCESS');

    // The decision is one audit entry about the claim id the opening answered, with the administrator who decided it.
    let entries: { action: string; subjectId: string; adminId: string; note: string | null }[] = [];
    for (let attempt = 0; attempt < 200 && entries.length === 0; attempt++) {
      entries = (await (
        await request('GET', `/admin/audit?subjectId=${claimId}`, undefined, admin.token)
      ).json()) as typeof entries;
      if (entries.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(entries).toEqual([
      expect.objectContaining({ action: 'claim-decided', subjectId: claimId, adminId: admin.id, note: NOTE }),
    ]);
  });
});
