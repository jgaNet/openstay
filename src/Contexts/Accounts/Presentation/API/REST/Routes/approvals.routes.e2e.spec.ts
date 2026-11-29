import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An engaging operation on an approval, over HTTP (ADR 100): the quote answers its digest; an approval is asked for the quote,
 * bound by that digest, and answered with the page where the person grants it; a booking asked for with the approval is refused
 * by name until the person grants, runs once they have, and spends the approval; an approval for another quote, or for a digest
 * that is not the quote's, is a mismatch and is given back; an approval for an intention expired already is refused at once.
 */
const PAGE = 'https://app.openstay.example/approvals/{id}';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ approvalPageUrl: PAGE });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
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

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const made = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  const id = (await settled(((await made.json()) as { operationId: string }).operationId)).result as unknown as string;
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token, id };
}

async function listing(token: string): Promise<string> {
  const body = {
    title: 'A place',
    city: 'Porto',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 2000,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', body, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Quote = { id: string; digest: string; validUntil: string; total: number };
async function quote(token: string, listingId: string, checkIn: string, checkOut: string): Promise<Quote> {
  const { id } = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!;
  return (await (await request('GET', `/quotes/${id}`, undefined, token)).json()) as Quote;
}

type Requested = { id: string; approveUrl: string; expiresAt: string };
async function approvalFor(token: string, q: Quote, digest = q.digest): Promise<Requested> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    { operation: 'BookStay', intentionId: q.id, digest, expiresAt: q.validUntil },
    token,
  );
  expect(asked.status).toBe(201);
  return (await asked.json()) as Requested;
}

const book = (token: string, quoteId: string, approvalId?: string) =>
  command('POST', '/bookings', { quoteId, approvalId }, token);

type ApprovalView = { id: string; status: string; usedAt: string | null; grantedAt: string | null };
const approvalsOf = async (token: string): Promise<ApprovalView[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as ApprovalView[];

describe('Accounts → Booking (Approvals)', () => {
  it('books on the approval the request answered, by its id, once the person granted it; before that, the booking waits', async () => {
    const host = await account('approvals-host-1@example.com', ['host']);
    const traveller = await account('approvals-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const q = await quote(traveller.token, listingId, '2027-03-02', '2027-03-05');
    expect(q.digest).toMatch(/^[0-9a-f]{64}$/);

    const approval = await approvalFor(traveller.token, q);
    expect(approval.approveUrl).toBe(`https://app.openstay.example/approvals/${approval.id}`);
    expect(approval.expiresAt).toBe(new Date(q.validUntil).toISOString());
    expect(await approvalsOf(traveller.token)).toEqual([
      expect.objectContaining({ id: approval.id, status: 'requested' }),
    ]);

    const early = await book(traveller.token, q.id, approval.id);
    expect(early).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });

    expect(
      (await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token)).status,
    ).toBe('SUCCESS');
    expect((await approvalsOf(traveller.token))[0]).toMatchObject({ id: approval.id, status: 'granted' });

    const booked = await book(traveller.token, q.id, approval.id);
    expect(booked.status).toBe('SUCCESS');
    const seen = (await (
      await request('GET', `/bookings/${booked.result!.id}`, undefined, traveller.token)
    ).json()) as {
      status: string;
      total: number;
    };
    expect(seen).toMatchObject({ status: 'confirmed', total: q.total });
    expect((await approvalsOf(traveller.token))[0]).toMatchObject({ id: approval.id, status: 'used' });
    expect(typeof (await approvalsOf(traveller.token))[0].usedAt).toBe('string');

    // Spent: a second booking on it is refused, and the quote's nights are taken anyway.
    const again = await book(traveller.token, q.id, approval.id);
    expect(again).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
  });

  it('refuses an approval bound to another digest or another quote as a mismatch, gives it back, and refuses an intention expired already', async () => {
    const host = await account('approvals-host-2@example.com', ['host']);
    const traveller = await account('approvals-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const first = await quote(traveller.token, listingId, '2027-04-02', '2027-04-05');
    const second = await quote(traveller.token, listingId, '2027-04-10', '2027-04-12');

    // An approval requested with a digest that is not the quote's: whoever asked lied, or the quote changed; nothing books on it.
    const forged = await approvalFor(traveller.token, first, 'not-the-quote');
    await command('POST', `/accounts/me/approvals/${forged.id}/grant`, undefined, traveller.token);
    expect(await book(traveller.token, first.id, forged.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });

    // An approval of one quote does not book another, and the refusal gives it back: it still stands for its own quote.
    const approval = await approvalFor(traveller.token, first);
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    expect(await book(traveller.token, second.id, approval.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });
    expect((await approvalsOf(traveller.token)).find(view => view.id === approval.id)).toMatchObject({
      status: 'granted',
    });
    expect((await book(traveller.token, first.id, approval.id)).status).toBe('SUCCESS');

    // Someone else's approval is not found; an approval that does not exist either; an intention expired already is refused at once.
    const stranger = await account('approvals-stranger-2@example.com', ['traveller']);
    const theirs = await quote(stranger.token, listingId, '2027-05-02', '2027-05-05');
    const theirApproval = await approvalFor(stranger.token, theirs);
    await command('POST', `/accounts/me/approvals/${theirApproval.id}/grant`, undefined, stranger.token);
    expect(await book(traveller.token, second.id, theirApproval.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotFound',
    });
    expect(await book(traveller.token, second.id, 'nope')).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotFound',
    });

    const stale = await request(
      'POST',
      '/accounts/me/approvals',
      { operation: 'BookStay', intentionId: second.id, digest: second.digest, expiresAt: '2020-01-01T00:00:00Z' },
      traveller.token,
    );
    expect(stale.status).toBe(422);
    expect(await stale.json()).toMatchObject({ error: 'ApprovalExpired' });
    expect((await request('POST', '/accounts/me/approvals', { operation: 'BookStay' }, traveller.token)).status).toBe(
      400,
    );
    expect((await request('GET', '/accounts/me/approvals')).status).toBe(401);

    // From the web, under the person's own session, a booking needs no approval.
    expect((await book(traveller.token, second.id)).status).toBe('SUCCESS');
  });

  it('is granted by nobody but the person: a stranger is refused by name, and twice is refused too', async () => {
    const host = await account('approvals-host-3@example.com', ['host']);
    const traveller = await account('approvals-traveller-3@example.com', ['traveller']);
    const stranger = await account('approvals-stranger-3@example.com', ['traveller']);
    const q = await quote(traveller.token, await listing(host.token), '2027-06-02', '2027-06-05');
    const approval = await approvalFor(traveller.token, q);

    const notYours = await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, stranger.token);
    expect(notYours).toMatchObject({ status: 'ERROR', error: 'NotYourApproval' });
    expect(
      (await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token)).status,
    ).toBe('SUCCESS');
    const twice = await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    expect(twice).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyGranted' });
    const unknown = await command('POST', '/accounts/me/approvals/nope/grant', undefined, traveller.token);
    expect(unknown).toMatchObject({ status: 'ERROR', error: 'NotFound' });
  });
});
