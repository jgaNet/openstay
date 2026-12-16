import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A host gives each listing the registration number the town hall gave it. A city that requires one publishes a listing only
 * with a number matching its format, which Regulations answers. The listing shows its number to anyone who sees the listing.
 */
const ADMIN = 'registration-admin@example.com';
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string }; error?: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const flat = {
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const registrationOf = async (id: string, token?: string) =>
  ((await (await request('GET', `/listings/${id}`, undefined, token)).json()) as { registrationNumber: string | null })
    .registrationNumber;

describe('PUT /v1/listings/{id}/registration-number', () => {
  it('is null until the host sets it, then shows it to anyone who sees the listing', async () => {
    const host = await accountWith('host.number@example.com', ['host']);
    const id = (await command('POST', '/listings', flat, host)).result!.id;
    expect(await registrationOf(id, host)).toBeNull();

    expect((await command('PUT', `/listings/${id}/registration-number`, { number: 'AL 123/4' }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await registrationOf(id, host)).toBe('AL 123/4');
    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await registrationOf(id)).toBe('AL 123/4');
  });

  it('is refused to anyone but the host, and in an archived listing, as the operation error', async () => {
    const host = await accountWith('host.number.refuse@example.com', ['host']);
    const intruder = await accountWith('intruder.number@example.com', ['host']);
    const id = (await command('POST', '/listings', flat, host)).result!.id;

    expect((await command('PUT', `/listings/${id}/registration-number`, { number: 'AL1' }, intruder)).status).toBe(
      'ERROR',
    );
    expect(await registrationOf(id, host)).toBeNull();

    await command('POST', `/listings/${id}/archive`, undefined, host);
    expect((await command('PUT', `/listings/${id}/registration-number`, { number: 'AL1' }, host)).status).toBe('ERROR');
  });

  it('refuses a number that is blank or over 50 characters as the operation error, and a bad shape with 400', async () => {
    const host = await accountWith('host.number.values@example.com', ['host']);
    const id = (await command('POST', '/listings', flat, host)).result!.id;

    for (const number of ['   ', 'x'.repeat(51), '']) {
      expect((await command('PUT', `/listings/${id}/registration-number`, { number }, host)).status).toBe('ERROR');
    }
    expect((await request('PUT', `/listings/${id}/registration-number`, { number: 12 }, host)).status).toBe(400);
    expect((await request('PUT', `/listings/${id}/registration-number`, {}, host)).status).toBe(400);
  });

  it('publishes a listing in a city with no rule without a number', async () => {
    const host = await accountWith('host.number.unruled@example.com', ['host']);
    const id = (await command('POST', '/listings', { ...flat, city: 'Gdansk' }, host)).result!.id;

    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  });
});

describe('Accounts → Listings', () => {
  it('makes an organisation in Accounts, keeps the id its request answered, and finds it on the listing moved into it', async () => {
    const host = await accountWith('accounts.listings.host@example.com', ['host']);
    const organisation = await command('POST', '/organisations', { name: 'Casa Verde' }, host);
    const organisationId = organisation.result!.id;
    const listing = (await command('POST', '/listings', { ...flat, city: 'Faro' }, host)).result!.id;

    expect((await command('POST', `/listings/${listing}/move-to-organisation`, { organisationId }, host)).status).toBe(
      'SUCCESS',
    );
    const read = (await (await request('GET', `/listings/${listing}`, undefined, host)).json()) as {
      organisationId: string | null;
    };
    expect(read.organisationId).toBe(organisationId);
  });
});

describe('Regulations → Listings', () => {
  it('publishes a listing only with a number matching the format its city requires, as Regulations answers it', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);
    const host = await accountWith('regulations.listings.host@example.com', ['host']);
    const city = 'Porto';

    const set = await request(
      'PUT',
      `/admin/cities/${city}/registration`,
      { required: true, pattern: '[A-Z]{2}\\d{3}' },
      admin,
    );
    expect(set.status).toBe(200);
    expect(await (await request('GET', `/cities/${city}/registration`)).json()).toEqual({
      required: true,
      pattern: '[A-Z]{2}\\d{3}',
    });

    const id = (await command('POST', '/listings', { ...flat, city }, host)).result!.id;
    expect(await command('POST', `/listings/${id}/publish`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'RegistrationNumberRequired',
    });

    await command('PUT', `/listings/${id}/registration-number`, { number: 'al123' }, host);
    expect(await command('POST', `/listings/${id}/publish`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'RegistrationNumberDoesNotMatch',
    });

    await command('PUT', `/listings/${id}/registration-number`, { number: 'AL123' }, host);
    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
  });
});
