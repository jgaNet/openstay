import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const send = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const read = (path: string, token?: string) => send('GET', path, undefined, token);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Outcome = { status: string; result?: { id: string }; error?: { type: string } };

async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await pause(20);
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<string> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  return (await login.json()).token;
}

const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('cancelling a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let listing: string;
  const description = {
    title: 'A place to cancel',
    city: 'Cancelton',
    capacity: 3,
    nightlyPrice: 10000,
    cleaningFee: 1001,
  };
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const quote = async (from: number, to: number) =>
    command(
      'POST',
      '/quotes',
      { listingId: listing, checkIn: inDays(from), checkOut: inDays(to), guests: 2 },
      traveller,
    );
  const book = async (from: number, to: number) =>
    (await command('POST', '/bookings', { quoteId: (await quote(from, to)).result!.id }, traveller)).result!.id;
  const booking = async (id: string, token = traveller) => (await read(`/bookings/${id}`, token)).json();
  const cancel = (id: string, token: string) => command('POST', `/bookings/${id}/cancel`, undefined, token);

  beforeAll(async () => {
    host = await account('cancel-host@example.com', ['host']);
    traveller = await account('cancel-traveller@example.com', ['traveller']);
    other = await account('cancel-other@example.com', ['traveller']);
    listing = (await command('POST', '/listings', { ...description, cancellationPolicy: 'moderate' }, host)).result!.id;
    await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 100 }, host);
    await command('POST', `/listings/${listing}/publish`, undefined, host);
  });

  it('by its traveller, under the policy it was made with: the tax back, half the host lines rounded down', async () => {
    const id = await book(3, 5);
    // The host makes the policy strict afterwards: the booking keeps moderate.
    expect(
      (await command('PUT', `/listings/${listing}`, { ...description, cancellationPolicy: 'strict' }, host)).status,
    ).toBe('SUCCESS');

    expect((await cancel(id, other)).error?.type).toBe('NotFound');
    expect((await cancel(id, traveller)).status).toBe('SUCCESS');
    const cancelled = await booking(id);
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      cancellationPolicy: 'moderate',
      total: 21401,
      cancellation: { by: 'traveller', refundable: 400 + 10500 },
      refund: { amount: 10900, status: 'owed' },
    });
    expect(Date.parse(cancelled.cancellation.at)).toBeLessThanOrEqual(Date.now());
    expect(await booking(id, host)).toMatchObject({ status: 'cancelled' });

    expect((await cancel(id, traveller)).error?.type).toBe('BookingNotConfirmed');
    expect((await quote(3, 5)).status).toBe('SUCCESS');
  });

  it('by its host: everything is owed back, and its nights are free again', async () => {
    const id = await book(20, 22);
    expect((await cancel(id, host)).status).toBe('SUCCESS');
    expect(await booking(id)).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'host', refundable: 21401 },
      refund: { amount: 21401, status: 'owed' },
    });
    expect(await book(20, 22)).toBeTruthy();
  });

  it('is refused without a sign-in, and for a booking that does not exist', async () => {
    expect((await send('POST', '/bookings/nope/cancel')).status).toBe(202);
    expect((await cancel('nope', traveller)).error?.type).toBe('NotFound');
  });
});
