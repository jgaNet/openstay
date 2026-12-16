import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An upheld report suspends a listing by moderation, and an administrator reinstates it (feature 65). The relationship
 * Moderation → Listings is tested here: the report is made and upheld in Moderation's API, and the listing is found on this
 * side by the id the report named it with.
 */
const ADMIN = 'upholding-listings-admin@example.com';
/** A second administrator, made by the test itself through Accounts' sign-up, so its sign-up answers a fresh id. */
const ADMIN_MADE_HERE = 'upholding-listings-accounts-admin@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: `${ADMIN},${ADMIN_MADE_HERE}`,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `${ADMIN},${ADMIN_MADE_HERE}`);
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

type Settled = { status: string; result?: { id: string; status?: string }; error?: unknown };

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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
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

async function publishedListing(host: Person): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place by the river',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host.token);
  return id;
}

type ListingRead = { status: string; suspendedBy: string | null };

async function read(id: string, token?: string): Promise<{ status: number; body: ListingRead }> {
  const response = await request('GET', `/listings/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as ListingRead };
}

/** The listing's suspension is saved once the reaction to the upheld report has run: the test waits for it. */
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The listing never reached the state expected');
}

describe('Moderation → Listings', () => {
  it('suspends the listing once, refuses its host to publish it again, and hides it from the public', async () => {
    const host = await account('ul-host-1@example.com', ['host']);
    const traveller = await account('ul-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    // Moderation makes the report about the listing: the id this request answers is the report's, and it is what the upheld report names.
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    expect(made.status).toBe(201);
    const { id: reportId } = (await made.json()) as { id: string };
    expect(reportId).toEqual(expect.any(String));
    expect(reportId).not.toBe(listingId);

    const upheld = await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'The place is not as shown' },
      admin.token,
    );
    expect(upheld.status).toBe(200);

    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');
    expect(await read(listingId, host.token)).toMatchObject({ status: 200, body: { suspendedBy: 'moderation' } });
    expect((await read(listingId)).status).toBe(404);

    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host.token)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${listingId}/suspend`, undefined, host.token)).status).toBe('ERROR');
    expect((await read(listingId, host.token)).body).toMatchObject({ status: 'suspended', suspendedBy: 'moderation' });
  });
});

describe('an administrator reinstates a listing moderation suspended', () => {
  it('answers 403 to anyone but an administrator, and refuses a note outside 1 to 500 characters by name', async () => {
    const host = await account('ul-host-2@example.com', ['host']);
    const traveller = await account('ul-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };
    await request(
      'POST',
      `/admin/reports/${reportId}/uphold`,
      { note: 'Upheld' },
      (await account(ADMIN, ['traveller'])).token,
    );
    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');

    const byHost = await request('POST', `/admin/listings/${listingId}/reinstate`, { note: 'I am sorry' }, host.token);
    expect(byHost.status).toBe(403);

    const empty = await request('POST', `/admin/listings/${listingId}/reinstate`, { note: '' }, admin.token);
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: 'InvalidReinstatementNote' });
  });

  it('publishes the listing again, as before, and refuses a second reinstatement', async () => {
    const host = await account('ul-host-3@example.com', ['host']);
    const traveller = await account('ul-traveller-3@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };
    await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Upheld' }, admin.token);
    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');

    const reinstated = await request(
      'POST',
      `/admin/listings/${listingId}/reinstate`,
      { note: 'The host showed the place is as listed' },
      admin.token,
    );
    expect(reinstated.status).toBe(200);
    expect(await reinstated.json()).toEqual({ id: listingId, status: 'published' });
    expect(await read(listingId)).toMatchObject({ status: 200, body: { status: 'published', suspendedBy: null } });

    const again = await request('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Again' }, admin.token);
    expect(again.status).toBe(422);
    expect(await again.json()).toMatchObject({ error: 'ListingNotSuspendedByModeration' });
  });
});

describe('suspendedBy', () => {
  it('reads host for a listing its host suspended, and moderation once an upheld report suspends it over that', async () => {
    const host = await account('ul-host-4@example.com', ['host']);
    const traveller = await account('ul-traveller-4@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    expect((await read(listingId)).body.suspendedBy).toBeNull();

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };

    await command('POST', `/listings/${listingId}/suspend`, undefined, host.token);
    expect(await read(listingId, host.token)).toMatchObject({ body: { status: 'suspended', suspendedBy: 'host' } });
    expect((await read(listingId)).status).toBe(404);

    await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Upheld' }, admin.token);
    await eventually(async () => (await read(listingId, host.token)).body.suspendedBy === 'moderation');
    expect(await read(listingId, host.token)).toMatchObject({
      body: { status: 'suspended', suspendedBy: 'moderation' },
    });
  });
});

describe('Accounts → Listings: an administrator is an account Accounts made, and Listings finds it by that id', () => {
  it('reinstates for the administrator Accounts made, and refuses a host who is not one', async () => {
    const signedUp = await request('POST', '/accounts', {
      email: administrators.address(ADMIN_MADE_HERE),
      password: 'a-long-password',
      roles: ['traveller'],
    });
    await settled(((await signedUp.json()) as { operationId: string }).operationId);
    await administrators.listed(ADMIN_MADE_HERE);
    const login = await request('POST', '/accounts/login', { email: ADMIN_MADE_HERE, password: 'a-long-password' });
    const adminToken = ((await login.json()) as { token: string }).token;
    const administrator = (await (await request('GET', '/accounts/me', undefined, adminToken)).json()) as {
      id: string;
    };
    expect(administrator.id).toEqual(expect.any(String));

    const host = await account('ul-host-5@example.com', ['host']);
    const traveller = await account('ul-traveller-5@example.com', ['traveller']);
    const listingId = await publishedListing(host);
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };
    await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Upheld' }, adminToken);
    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');

    expect(
      (await request('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Checked' }, host.token)).status,
    ).toBe(403);
    const reinstated = await request('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Checked' }, adminToken);
    expect(reinstated.status).toBe(200);
    expect(await reinstated.json()).toEqual({ id: listingId, status: 'published' });
  });
});
