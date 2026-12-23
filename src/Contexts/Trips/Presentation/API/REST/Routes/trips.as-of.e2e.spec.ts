import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A trip's « now » on another day over HTTP (ADR 230): a test account, marked by an administrator, reads it as of the day it asks,
 * the weather missing as SimulatedDay; a member who is not a test account is refused AsOfForTestersOnly (403), and a day that is none
 * InvalidAsOf (400).
 */
const ADMIN = 'as-of-admin@example.com';

let app: FastifyApplication;
let api: string;
let admin: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  admin = (await account(ADMIN, ['host'])).token;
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

type Settled = { status: string; result?: { id: string }; error?: string };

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

/** Sends a command, follows it to its outcome, and answers the outcome. */
async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Signs an account up and in: its id is the one the sign-up answered, as its operation's result. */
async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  const signedUp = (await settled(((await accepted.json()) as { operationId: string }).operationId)).result as unknown;
  const id = typeof signedUp === 'string' ? signedUp : (signedUp as { id: string }).id;
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { id, token: ((await login.json()) as { token: string }).token };
}

describe('GET /trips/{id}/now?asOf=', () => {
  it('answers a test account the trip as of the day it asks, and refuses anyone else by name', async () => {
    const tester = await account('as-of-tester@example.com', ['traveller']);
    const friend = await account('as-of-friend@example.com', ['traveller']);
    expect(await command('POST', `/admin/accounts/${tester.id}/mark-as-tester`, undefined, admin)).toMatchObject({
      status: 'SUCCESS',
    });
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Provence',
        stages: [
          { place: { name: 'Avignon', lat: 43.95, lng: 4.81 }, checkIn: '2027-05-10', checkOut: '2027-05-13' },
          { place: { name: 'Nice', lat: 43.7, lng: 7.27 }, checkIn: '2027-05-13', checkOut: '2027-05-16' },
        ],
      },
      tester.token,
    );
    const tripId = created.result!.id;
    const invitation = (
      (await (await request('GET', `/trips/${tripId}`, undefined, tester.token)).json()) as {
        invitation: string;
      }
    ).invitation;
    expect((await request('POST', `/trip-invitations/${invitation}/join`, {}, friend.token)).status).toBe(200);

    const read = await request('GET', `/trips/${tripId}/now?asOf=2027-05-13`, undefined, tester.token);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      today: '2027-05-13',
      phase: 'during',
      stage: { place: { name: 'Nice' } },
      leaving: { place: { name: 'Avignon' } },
      weather: null,
      weatherMissing: 'SimulatedDay',
    });

    const refused = await request('GET', `/trips/${tripId}/now?asOf=2027-05-13`, undefined, friend.token);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'AsOfForTestersOnly' });
    expect((await request('GET', `/trips/${tripId}/now`, undefined, friend.token)).status).toBe(200);
    const invalid = await request('GET', `/trips/${tripId}/now?asOf=next-week`, undefined, tester.token);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: 'InvalidAsOf' });
  });
});
