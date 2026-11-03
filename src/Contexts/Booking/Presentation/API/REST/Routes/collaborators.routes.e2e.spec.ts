import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The members of an organisation work its listings' calendars and bookings as their host does: a manager blocks and frees
 * nights, a viewer reads them and changes nothing, and a stranger finds nothing (docs/adr/0027-collaborators-are-read-when-the-command-runs.md).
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

async function organisationWithListing(owner: string): Promise<{ organisationId: string; listingId: string }> {
  const organisationId = (await command('POST', '/organisations', { name: 'Mar Alto' }, owner)).result!.id;
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Porto',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    owner,
  );
  const listingId = drafted.result!.id;
  await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner);
  return { organisationId, listingId };
}

const calendarOf = (listingId: string, token: string) =>
  request('GET', `/listings/${listingId}/calendar?from=2027-08-01&to=2027-08-04`, undefined, token);

describe('Collaborators: an organisation’s calendar and bookings are its members’ to read, and its managers’ to change', () => {
  it('a manager reads and blocks the calendar, a viewer reads it and blocks nothing, and a stranger finds nothing', async () => {
    const owner = await account('collab-booking-owner-1@example.com', ['host']);
    const manager = await account('collab-booking-manager-1@example.com', ['traveller']);
    const viewer = await account('collab-booking-viewer-1@example.com', ['traveller']);
    const stranger = await account('collab-booking-stranger-1@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-booking-manager-1@example.com', role: 'manager' },
      owner,
    );
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-booking-viewer-1@example.com', role: 'viewer' },
      owner,
    );

    expect((await calendarOf(listingId, manager)).status).toBe(200);
    expect((await calendarOf(listingId, viewer)).status).toBe(200);
    expect((await calendarOf(listingId, stranger)).status).toBe(404);

    const block = { from: '2027-08-01', to: '2027-08-03' };
    expect((await command('POST', `/listings/${listingId}/block`, block, viewer)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${listingId}/block`, block, manager)).status).toBe('SUCCESS');
  });

  it('a manager and a viewer read a listing’s bookings, and a removed member reads them no more', async () => {
    const owner = await account('collab-booking-owner-2@example.com', ['host']);
    const viewer = await account('collab-booking-viewer-2@example.com', ['traveller']);
    const { organisationId, listingId } = await organisationWithListing(owner);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'collab-booking-viewer-2@example.com', role: 'viewer' },
      owner,
    );

    expect((await request('GET', `/listings/${listingId}/bookings`, undefined, viewer)).status).toBe(200);

    const memberId = (
      (await (await request('GET', `/organisations/${organisationId}`, undefined, owner)).json()) as {
        members: { accountId: string; email: string }[];
      }
    ).members.find(member => member.email === 'collab-booking-viewer-2@example.com')!.accountId;
    await command('POST', `/organisations/${organisationId}/members/${memberId}/remove`, undefined, owner);

    expect((await request('GET', `/listings/${listingId}/bookings`, undefined, viewer)).status).toBe(404);
    expect((await calendarOf(listingId, viewer)).status).toBe(404);
  });
});
