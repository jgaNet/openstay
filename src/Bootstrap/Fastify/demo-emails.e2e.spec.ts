import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The demo accounts named in configuration (DEMO_EMAILS): a host signs up and publishes a listing, the application stops, and it starts
 * again on the same database with `demoEmails` naming the host. At that start Accounts marks the host as a demo account, and Booking
 * hears of it through the outbox, found by the id the sign-up answered: the listing is found only by a search that asks for the
 * examples, and a quote of it is refused by the name `ExampleListing`. A start with an email that names no account starts all the same.
 */
let databaseUrl: string;
let app: FastifyApplication;
let api: string;

async function start(demoEmails: string) {
  app = await createApplication({ databaseUrl, demoEmails });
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

type Settled = { status: string; result?: unknown; error?: string };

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

const idOf = (result: unknown) => (typeof result === 'string' ? result : (result as { id: string }).id);

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  return idOf((await settled(((await accepted.json()) as { operationId: string }).operationId)).result);
}

async function signIn(email: string): Promise<string> {
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    value = await read();
  }
  return value;
}

const searched = async (city: string, query = '') =>
  (await (await request('GET', `/listings?city=${city}${query}`)).json()) as { id: string; example: boolean }[];

describe('Accounts → Booking', () => {
  it('marks the host DEMO_EMAILS names at the next start, and Booking finds its listing only as an example, by the id Accounts answered', async () => {
    const city = `DemoEmails-${Date.now()}`;
    await start('');
    const hostId = await account('configured-demo@example.com', ['host']);
    await account('configured-traveller@example.com', ['traveller']);
    const host = await signIn('configured-demo@example.com');
    const listingId = idOf(
      (
        await command(
          'POST',
          '/listings',
          {
            title: 'A place that shows Port Ouvert',
            city,
            capacity: 2,
            nightlyPrice: 10000,
            cleaningFee: 0,
            cancellationPolicy: 'flexible',
          },
          host,
        )
      ).result,
    );
    await command('POST', `/listings/${listingId}/publish`, undefined, host);
    expect((await searched(city)).map(each => each.id)).toEqual([listingId]);
    await app.stop();

    // Named in configuration, beside an email that names no account: the start goes on, and the host is marked.
    await start('nobody-configured@example.com, configured-demo@example.com');
    const examples = await eventually(
      () => searched(city, '&example=only'),
      listings => listings.length === 1,
    );
    expect(examples).toEqual([expect.objectContaining({ id: listingId, example: true })]);
    expect(await searched(city)).toEqual([]);

    const traveller = await signIn('configured-traveller@example.com');
    expect(
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-06-02', checkOut: '2027-06-04', guests: 2 },
        traveller,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'ExampleListing' });

    // The listing's page says it is an example of the host the sign-up answered.
    expect(await (await request('GET', `/listings/${listingId}`)).json()).toMatchObject({ hostId, example: true });
  });
});
