import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A cancellation on an approval, over HTTP (ADR 100, ADR 119): the booking answers what cancelling it now would refund for the
 * reader and the digest that binds an approval of it; a cancellation asked for with the approval waits for the person; granting
 * cancels, as the person, by the booking's id, refunds what the booking said, and the approval reads executed; an approval the
 * traveller requested is not the host's; from the web, a cancellation needs none.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function listing(token: string): Promise<string> {
  const body = {
    title: 'A place',
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 2000,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', body, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function booked(traveller: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!.id;
  return (await command('POST', '/bookings', { quoteId }, traveller)).result!.id;
}

type Booking = {
  id: string;
  status: string;
  total: number;
  digest: string;
  cancellationNow: { by: string; refundable: number };
  cancellation?: { by: string; refundable: number };
};
const read = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

const soon = () => new Date(Date.now() + 30 * 60_000).toISOString();
async function approvalFor(token: string, bookingId: string, digest: string): Promise<string> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    { operation: 'CancelBooking', intentionId: bookingId, digest, expiresAt: soon() },
    token,
  );
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}

const cancel = (token: string, bookingId: string, approvalId?: string) =>
  command('POST', `/bookings/${bookingId}/cancel`, approvalId ? { approvalId } : undefined, token);

type Approval = { id: string; status: string; result: unknown; error: { name: string; status: number } | null };
const approvalsOf = async (token: string): Promise<Approval[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as Approval[];

describe('Accounts → Booking (Approvals: cancellation)', () => {
  it('cancels on the approval the request answered, by its id, when the person grants it, and refunds what the booking said', async () => {
    const host = await account('cancel-approval-host-1@example.com', ['host']);
    const traveller = await account('cancel-approval-traveller-1@example.com', ['traveller']);
    const bookingId = await booked(traveller, await listing(host), '2027-08-02', '2027-08-05');

    const before = await read(bookingId, traveller);
    expect(before.digest).toMatch(/^[0-9a-f]{64}$/);
    // A flexible policy, far from check-in: the traveller gets everything back; the host would refund everything too.
    expect(before.cancellationNow).toEqual({ by: 'traveller', refundable: 32000 });
    expect((await read(bookingId, host)).cancellationNow).toEqual({ by: 'host', refundable: 32000 });

    const approvalId = await approvalFor(traveller, bookingId, before.digest);
    expect(await cancel(traveller, bookingId, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotGranted',
    });
    expect((await read(bookingId, traveller)).status).toBe('confirmed');

    // Granting cancels, as the traveller: the approval reads executed, and a call made with it runs nothing again.
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, traveller)).status).toBe(
      'SUCCESS',
    );
    const after = await read(bookingId, traveller);
    expect(after).toMatchObject({ status: 'cancelled', cancellation: { by: 'traveller', refundable: 32000 } });
    expect(after.digest).not.toBe(before.digest);
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      error: null,
    });
    expect(await cancel(traveller, bookingId, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalAlreadyUsed',
    });
  });

  it('refuses an approval bound to another booking or another party, cancels its own when granted, and asks none from the web', async () => {
    const host = await account('cancel-approval-host-2@example.com', ['host']);
    const traveller = await account('cancel-approval-traveller-2@example.com', ['traveller']);
    const listingId = await listing(host);
    const first = await booked(traveller, listingId, '2027-09-02', '2027-09-05');
    const second = await booked(traveller, listingId, '2027-09-10', '2027-09-12');

    // The host's digest is not the traveller's (who cancels is part of the refund): the host's approval does not cancel for the traveller.
    const hostView = await read(first, host);
    const hostApproval = await approvalFor(host, first, hostView.digest);
    expect(await cancel(traveller, first, hostApproval)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotFound' });

    // An approval of one booking does not cancel another; granted, it cancels its own, and is spent.
    const approval = await approvalFor(traveller, first, (await read(first, traveller)).digest);
    expect(await cancel(traveller, second, approval)).toMatchObject({ status: 'ERROR', error: 'ApprovalMismatch' });
    expect((await approvalsOf(traveller)).find(view => view.id === approval)).toMatchObject({ status: 'pending' });
    await command('POST', `/accounts/me/approvals/${approval}/grant`, undefined, traveller);
    expect((await read(first, traveller)).status).toBe('cancelled');
    expect((await read(second, traveller)).status).toBe('confirmed');
    expect(await cancel(traveller, first, approval)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });

    // From the web, under the person's own session, a cancellation needs no approval; a body of the wrong shape is a 400.
    expect((await request('POST', `/bookings/${second}/cancel`, { approvalId: 3 }, traveller)).status).toBe(400);
    expect((await cancel(traveller, second)).status).toBe('SUCCESS');
    expect((await read(second, traveller)).status).toBe('cancelled');
  });
});

describe('Accounts → Booking (Approvals: withdrawing a request)', () => {
  it('withdraws a request still waiting on the cancellation’s approval: it refunds nothing, and the digest read is the one used', async () => {
    const host = await account('withdraw-approval-host-1@example.com', ['host']);
    const traveller = await account('withdraw-approval-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host);
    await command('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host);
    const bookingId = await booked(traveller, listingId, '2027-10-02', '2027-10-05');

    const before = await read(bookingId, traveller);
    expect(before).toMatchObject({ status: 'requested', cancellationNow: { by: 'traveller', refundable: 0 } });

    const approvalId = await approvalFor(traveller, bookingId, before.digest);
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, traveller)).status).toBe(
      'SUCCESS',
    );
    expect(await read(bookingId, traveller)).toMatchObject({ status: 'withdrawn' });
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      error: null,
    });
  });
});

describe('Accounts → Booking (Approvals: accepting a request)', () => {
  it('accepts a request on the approval the request answered, by its id, when the host grants it; the traveller’s approval is not the host’s', async () => {
    const host = await account('accept-approval-host-1@example.com', ['host']);
    const traveller = await account('accept-approval-traveller-1@example.com', ['traveller']);
    const listingId = await listing(host);
    await command('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-11-02', checkOut: '2027-11-05', guests: 2 },
        traveller,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id;
    expect((await read(bookingId, host)).status).toBe('requested');

    const accept = (approvalId?: string) =>
      command('POST', `/bookings/${bookingId}/accept`, approvalId ? { approvalId } : undefined, host);
    const asked = async (token: string, digest: string) => {
      const response = await request(
        'POST',
        '/accounts/me/approvals',
        { operation: 'AcceptBookingRequest', intentionId: bookingId, digest, expiresAt: soon() },
        token,
      );
      expect(response.status).toBe(201);
      return ((await response.json()) as { id: string }).id;
    };

    // The traveller's digest is not the host's: an approval the traveller requested does not serve the host, and granted, it
    // accepts nothing for them — the rule that refuses a traveller fails it.
    const travellers = await asked(traveller, (await read(bookingId, traveller)).digest);
    await command('POST', `/accounts/me/approvals/${travellers}/grant`, undefined, traveller);
    expect((await approvalsOf(traveller)).find(view => view.id === travellers)).toMatchObject({ status: 'failed' });
    expect((await read(bookingId, host)).status).toBe('requested');
    expect(await accept(travellers)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotFound' });

    const approvalId = await asked(host, (await read(bookingId, host)).digest);
    expect(await accept(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });
    await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host);
    expect((await read(bookingId, host)).status).toBe('confirmed');
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({ status: 'executed' });
    expect(await accept(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
    expect((await request('POST', `/bookings/${bookingId}/accept`, { approvalId: 3 }, host)).status).toBe(400);
  });
});
