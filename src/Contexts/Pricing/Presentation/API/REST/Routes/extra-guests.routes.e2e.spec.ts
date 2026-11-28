import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host sets the guests a listing's price includes and the fee for each guest above them. A stay for more guests gets a line of
 * its own, for the host, named, and no discount applies to it; a stay within the guests it includes, or a fee of 0, has none.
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

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A published listing in Lisbon that takes four guests, and returns its id. */
async function listing(token: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 10000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const linesOf = async (quoteId: string, token: string) =>
  (
    (await (await request('GET', `/quotes/${quoteId}`, undefined, token)).json()) as {
      lines: { label: string; for: string; amount: number }[];
    }
  ).lines;

describe('The extra guest fee of a listing', () => {
  it('is none until its host sets it, and then the listing shows it', async () => {
    const host = await account('host-extra-guests-1@example.com', ['host']);
    const id = await listing(host);

    const before = (await (await request('GET', `/listings/${id}`)).json()) as { extraGuests: unknown };
    expect(before.extraGuests).toBeNull();

    const set = await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host);
    expect(set.status).toBe('SUCCESS');

    const after = (await (await request('GET', `/listings/${id}`)).json()) as { extraGuests: unknown };
    expect(after.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
  });

  it('is refused for anyone but its host, and for a value out of its range', async () => {
    const host = await account('host-extra-guests-2@example.com', ['host']);
    const someoneElse = await account('someone-extra-guests-2@example.com', ['host']);
    const id = await listing(host);

    expect(
      (await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, someoneElse))
        .status,
    ).toBe('ERROR');
    expect(
      (await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 21, perGuestPerNight: 1500 }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: -1 }, host)).status,
    ).toBe('ERROR');
  });

  it('gives a quote for more guests a named line for the host, after the nights, and no discount on it', async () => {
    const host = await account('host-extra-guests-3@example.com', ['host']);
    const traveller = await account('traveller-extra-guests-3@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host);
    await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host);

    const given = await ask(traveller, id, '2027-03-02', '2027-03-09', 4);
    expect(given.status).toBe('SUCCESS');

    expect(await linesOf(given.result!.id, traveller)).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Extra guests', for: 'host', amount: 2 * 7 * 1500 },
      { label: 'Cleaning fee', for: 'host', amount: 2000 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
  });

  it('has no extra guests line for a stay within the guests it includes, nor when the fee is 0', async () => {
    const host = await account('host-extra-guests-4@example.com', ['host']);
    const traveller = await account('traveller-extra-guests-4@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 1500 }, host);

    const twoGuests = await ask(traveller, id, '2027-03-02', '2027-03-05', 2);
    const labels = (await linesOf(twoGuests.result!.id, traveller)).map(line => line.label);
    expect(labels).not.toContain('Extra guests');

    await command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 2, perGuestPerNight: 0 }, host);
    const freeFee = await ask(traveller, id, '2027-03-02', '2027-03-05', 4);
    const freeLabels = (await linesOf(freeFee.result!.id, traveller)).map(line => line.label);
    expect(freeLabels).not.toContain('Extra guests');
  });
});
