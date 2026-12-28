import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
/**
 * Where each member sets out from and goes after the trip, over HTTP (the storm journey-ends): each sets their own, the group reads
 * them on the trip, null forgets one, a place with no name is refused InvalidJourneyEnd, and a stranger NotATripMember.
 */
let app: FastifyApplication;
let api: string;

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
});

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
): Promise<{ status: string; error?: string; result?: Record<string, unknown> & { id: string } }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string; result?: Record<string, unknown> & { id: string } };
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

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Member = { accountId: string; startPlace: unknown; endPlace: unknown };
const members = async (tripId: string, token: string) =>
  ((await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as { members: Member[] }).members;

describe('Trips: where each member sets out from and goes after', () => {
  it('keeps each member their own places, read by the group, and refuses by name', async () => {
    const owner = await account(`ends-${Date.now()}@example.com`);
    const friend = await account(`ends-friend-${Date.now()}@example.com`);
    const stranger = await account(`ends-stranger-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Atlantique',
        from: after(10),
        to: after(12),
        stages: [{ place: { name: 'La Rochelle' }, checkIn: after(10), checkOut: after(12) }],
      },
      owner,
    );
    const tripId = created.result!.id;
    const invitation = (
      (await (await request('GET', `/trips/${tripId}`, undefined, owner)).json()) as { invitation: string }
    ).invitation;
    expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, friend)).status).toBeLessThan(300);

    // Unknown until said.
    expect((await members(tripId, owner)).every(m => m.startPlace === null && m.endPlace === null)).toBe(true);

    const set = await command(
      'PATCH',
      `/trips/${tripId}/members/me`,
      {
        startPlace: { name: 'Rennes', lat: 48.11, lng: -1.68 },
        startMode: 'train',
        startTime: '07:45',
        endPlace: { name: 'Nantes' },
      },
      owner,
    );
    expect(set.status).toBe('SUCCESS');
    await command('PATCH', `/trips/${tripId}/members/me`, { startPlace: { name: 'Lille' } }, friend);
    const read = await members(tripId, friend);
    const ownerId = read.find(m => (m.startPlace as { name?: string } | null)?.name === 'Rennes')!.accountId;
    expect(read.find(m => m.accountId === ownerId)).toMatchObject({
      startPlace: { name: 'Rennes', lat: 48.11, lng: -1.68 },
      startMode: 'train',
      startTime: '07:45',
      endPlace: { name: 'Nantes', lat: null, lng: null },
      endMode: null,
      endTime: null,
    });
    expect(read.find(m => m.accountId !== ownerId)).toMatchObject({ startPlace: { name: 'Lille' }, endPlace: null });

    // Null forgets it, left out keeps it.
    await command('PATCH', `/trips/${tripId}/members/me`, { endPlace: null }, owner);
    expect((await members(tripId, owner)).find(m => m.accountId === ownerId)).toMatchObject({
      startPlace: { name: 'Rennes' },
      endPlace: null,
    });

    // Refused by name: a place with no name; a stranger. The shape alone is the transport's: a place that is not an object, 400.
    expect((await command('PATCH', `/trips/${tripId}/members/me`, { startPlace: { name: ' ' } }, owner)).error).toBe(
      'InvalidJourneyEnd',
    );
    expect(
      (await command('PATCH', `/trips/${tripId}/members/me`, { startPlace: { name: 'Paris' } }, stranger)).error,
    ).toBe('NotATripMember');
    expect((await request('PATCH', `/trips/${tripId}/members/me`, { startPlace: 'Paris' }, owner)).status).toBe(400);
    expect((await request('PATCH', `/trips/${tripId}/members/me`, {})).status).toBe(401);
  });
});
