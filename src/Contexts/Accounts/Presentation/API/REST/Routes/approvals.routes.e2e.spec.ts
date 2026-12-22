import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An engaging operation on an approval, over HTTP (ADR 100, ADR 119): the quote answers its digest; an approval is asked for the
 * quote, bound by that digest, with the operation's arguments, and answered with the page where the person grants it; a booking
 * asked for with the approval is refused by name until the person grants; granting books, as the traveller, by the id the
 * request answered, and the approval reads executed with the booking's id; it is spent for any call made with it after. An
 * approval for a digest that is not the quote's fails as a mismatch; the person may refuse one instead, for good; an approval for
 * an intention expired already is refused at once; another account's approval is not found.
 */
const PAGE = 'https://app.akoste.example/approvals/{id}';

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

type Requested = { id: string; approveUrl: string; expiresAt: string; status: string };
async function approvalFor(
  token: string,
  q: Quote,
  digest = q.digest,
  args?: Record<string, unknown>,
): Promise<Requested> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    { operation: 'BookStay', intentionId: q.id, digest, expiresAt: q.validUntil, ...(args ? { arguments: args } : {}) },
    token,
  );
  expect(asked.status).toBe(201);
  return (await asked.json()) as Requested;
}

const book = (token: string, quoteId: string, approvalId?: string) =>
  command('POST', '/bookings', { quoteId, approvalId }, token);

type ApprovalView = {
  id: string;
  status: string;
  arguments: Record<string, unknown>;
  grantedAt: string | null;
  executedAt: string | null;
  failedAt: string | null;
  refusedAt: string | null;
  result: unknown;
  error: { name: string; status: number } | null;
};
const approvalsOf = async (token: string): Promise<ApprovalView[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as ApprovalView[];
const approvalOf = async (token: string, id: string): Promise<ApprovalView> =>
  (await (await request('GET', `/accounts/me/approvals/${id}`, undefined, token)).json()) as ApprovalView;

describe('Accounts → Booking (Approvals)', () => {
  it('books on the approval the request answered, by its id, when the person grants it; before that, the booking waits', async () => {
    const host = await account('approvals-host-1@example.com', ['host']);
    const traveller = await account('approvals-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const q = await quote(traveller.token, listingId, '2027-03-02', '2027-03-05');
    expect(q.digest).toMatch(/^[0-9a-f]{64}$/);

    const approval = await approvalFor(traveller.token, q, q.digest, { idempotencyKey: 'approvals-key-1' });
    expect(approval.approveUrl).toBe(`https://app.akoste.example/approvals/${approval.id}`);
    expect(approval.expiresAt).toBe(new Date(q.validUntil).toISOString());
    expect(approval.status).toBe('pending');
    expect(await approvalsOf(traveller.token)).toEqual([
      expect.objectContaining({ id: approval.id, status: 'pending', arguments: { idempotencyKey: 'approvals-key-1' } }),
    ]);

    const early = await book(traveller.token, q.id, approval.id);
    expect(early).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });

    // Granting books, as the traveller: the approval reads executed, its result the booking's id.
    expect(
      (await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token)).status,
    ).toBe('SUCCESS');
    const executed = await approvalOf(traveller.token, approval.id);
    expect(executed).toMatchObject({
      id: approval.id,
      status: 'executed',
      arguments: { idempotencyKey: 'approvals-key-1' },
      failedAt: null,
      refusedAt: null,
      error: null,
    });
    expect(typeof executed.grantedAt).toBe('string');
    expect(typeof executed.executedAt).toBe('string');
    const bookingId = (executed.result as { id: string }).id;
    const seen = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      status: string;
      total: number;
    };
    expect(seen).toMatchObject({ status: 'confirmed', total: q.total });
    expect((await approvalsOf(traveller.token))[0]).toEqual(executed);

    // Spent: a booking asked for with it now is refused, and nothing is booked twice.
    const again = await book(traveller.token, q.id, approval.id);
    expect(again).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
  });

  it('books a quote once: a second approval of the same quote, asked because the first one’s answer was lost, answers the booking the first made', async () => {
    // The benchmark's pilot, scenario B10: the first approval ran, its answer never reached the assistant, which asked again for the
    // same quote without a key. The second used to be refused as NightsNotAvailable — the traveller's own booking had taken them —
    // and read as “nothing was booked”.
    const host = await account('approvals-host-b10@example.com', ['host']);
    const traveller = await account('approvals-traveller-b10@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const q = await quote(traveller.token, listingId, '2027-04-02', '2027-04-05');

    const first = await approvalFor(traveller.token, q);
    await command('POST', `/accounts/me/approvals/${first.id}/grant`, undefined, traveller.token);
    const booked = (await approvalOf(traveller.token, first.id)).result as { id: string };
    expect(await approvalOf(traveller.token, first.id)).toMatchObject({ status: 'executed' });

    const second = await approvalFor(traveller.token, q);
    await command('POST', `/accounts/me/approvals/${second.id}/grant`, undefined, traveller.token);
    expect(await approvalOf(traveller.token, second.id)).toMatchObject({
      status: 'executed',
      result: { id: booked.id },
      error: null,
    });

    const mine = (await (await request('GET', '/bookings/mine', undefined, traveller.token)).json()) as {
      id: string;
    }[];
    expect(mine.map(booking => booking.id)).toEqual([booked.id]);
  });

  it('fails an approval bound to another digest as a mismatch, books no other quote on it, and refuses an intention expired already', async () => {
    const host = await account('approvals-host-2@example.com', ['host']);
    const traveller = await account('approvals-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const first = await quote(traveller.token, listingId, '2027-04-02', '2027-04-05');
    const second = await quote(traveller.token, listingId, '2027-04-10', '2027-04-12');

    // An approval requested with a digest that is not the quote's: whoever asked lied, or the quote changed; granting books
    // nothing, and the approval is failed by that rule, with the status the same refusal has over the API.
    const forged = await approvalFor(traveller.token, first, 'not-the-quote');
    await command('POST', `/accounts/me/approvals/${forged.id}/grant`, undefined, traveller.token);
    expect(await approvalOf(traveller.token, forged.id)).toMatchObject({
      status: 'failed',
      result: null,
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    expect(await book(traveller.token, first.id, forged.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });

    // An approval of one quote does not book another; granted, it books its own.
    const approval = await approvalFor(traveller.token, first);
    expect(await book(traveller.token, second.id, approval.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });
    expect(await approvalOf(traveller.token, approval.id)).toMatchObject({ status: 'pending' });
    await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    expect(await approvalOf(traveller.token, approval.id)).toMatchObject({ status: 'executed' });

    // Someone else's approval is not found, to the API as to a booking; an approval that does not exist either; an intention
    // expired already is refused at once.
    const stranger = await account('approvals-stranger-2@example.com', ['traveller']);
    const theirs = await quote(stranger.token, listingId, '2027-05-02', '2027-05-05');
    const theirApproval = await approvalFor(stranger.token, theirs);
    expect(await book(traveller.token, second.id, theirApproval.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotFound',
    });
    const notMine = await request('GET', `/accounts/me/approvals/${theirApproval.id}`, undefined, traveller.token);
    expect(notMine.status).toBe(404);
    expect(await notMine.json()).toMatchObject({ error: 'NotFound' });
    expect((await request('GET', '/accounts/me/approvals/nope', undefined, traveller.token)).status).toBe(404);
    expect((await request('GET', `/accounts/me/approvals/${theirApproval.id}`)).status).toBe(401);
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
    const notAnObject = { operation: 'BookStay', intentionId: second.id, digest: second.digest, arguments: 'k' };
    expect(
      (
        await request(
          'POST',
          '/accounts/me/approvals',
          { ...notAnObject, expiresAt: second.validUntil },
          traveller.token,
        )
      ).status,
    ).toBe(400);
    expect((await request('GET', '/accounts/me/approvals')).status).toBe(401);

    // From the web, under the person's own session, a booking needs no approval.
    expect((await book(traveller.token, second.id)).status).toBe('SUCCESS');
  });

  it('is granted, or refused, by nobody but the person; refused, nothing runs on it, ever', async () => {
    const host = await account('approvals-host-3@example.com', ['host']);
    const traveller = await account('approvals-traveller-3@example.com', ['traveller']);
    const stranger = await account('approvals-stranger-3@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const q = await quote(traveller.token, listingId, '2027-06-02', '2027-06-05');
    const approval = await approvalFor(traveller.token, q);

    const notYours = await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, stranger.token);
    expect(notYours).toMatchObject({ status: 'ERROR', error: 'NotYourApproval' });
    expect(
      (await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token)).status,
    ).toBe('SUCCESS');
    const twice = await command('POST', `/accounts/me/approvals/${approval.id}/grant`, undefined, traveller.token);
    expect(twice).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
    const unknown = await command('POST', '/accounts/me/approvals/nope/grant', undefined, traveller.token);
    expect(unknown).toMatchObject({ status: 'ERROR', error: 'NotFound' });
    const tooLate = await command('POST', `/accounts/me/approvals/${approval.id}/refuse`, undefined, traveller.token);
    expect(tooLate).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });

    // The person says no: for good. Nothing grants it, retries it or runs on it after.
    const other = await quote(traveller.token, listingId, '2027-06-10', '2027-06-12');
    const declined = await approvalFor(traveller.token, other);
    const refuse = (token: string) => command('POST', `/accounts/me/approvals/${declined.id}/refuse`, undefined, token);
    expect(await refuse(stranger.token)).toMatchObject({ status: 'ERROR', error: 'NotYourApproval' });
    expect((await refuse(traveller.token)).status).toBe('SUCCESS');
    const refused = await approvalOf(traveller.token, declined.id);
    expect(refused).toMatchObject({ status: 'refused', grantedAt: null, executedAt: null, result: null, error: null });
    expect(typeof refused.refusedAt).toBe('string');
    expect(await refuse(traveller.token)).toMatchObject({ status: 'ERROR', error: 'ApprovalRefused' });
    expect(
      await command('POST', `/accounts/me/approvals/${declined.id}/grant`, undefined, traveller.token),
    ).toMatchObject({ status: 'ERROR', error: 'ApprovalRefused' });
    expect(
      await command('POST', `/accounts/me/approvals/${declined.id}/retry`, undefined, traveller.token),
    ).toMatchObject({ status: 'ERROR', error: 'ApprovalRefused' });
    expect(await book(traveller.token, other.id, declined.id)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalRefused',
    });
    expect(await approvalOf(traveller.token, declined.id)).toMatchObject({ status: 'refused' });
  });
});
