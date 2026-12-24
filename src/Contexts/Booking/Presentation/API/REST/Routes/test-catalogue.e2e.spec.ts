import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The test catalogue (deployments/test/catalogue.mjs, ADR 212), as seed.mjs makes it through the API: a test traveller searching
 * Avignon or Aix-en-Provence finds at least five of its listings in each, paid and free, every cancellation policy, sorted by price
 * when asked, the free ones first (0 a night); each paid one carries the tourist tax its host declared.
 */
import { pathToFileURL } from 'node:url';

type Spec = {
  title: string;
  place: { town: string };
  body: Record<string, unknown>;
  location: Record<string, unknown>;
  mode: string;
  free: { free: true; maxNights: number } | null;
  touristTax: number | null;
};
const ADMIN = 'catalogue-admin@example.com';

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

/** Makes a catalogue listing as seed.mjs does, photo aside: there is no photo store in a test run. */
async function made(spec: Spec, token: string): Promise<string> {
  const id = (await command('POST', '/listings', spec.body, token)).result!.id;
  for (const [path, body] of [
    ['location', spec.location],
    ...(spec.free ? [['free-hosting', spec.free]] : []),
    ...(spec.touristTax !== null ? [['tourist-tax', { perGuestPerNight: spec.touristTax }]] : []),
    ['booking-mode', { mode: spec.mode }],
  ] as [string, unknown][])
    expect(await command('PUT', `/listings/${id}/${path}`, body, token)).toMatchObject({ status: 'SUCCESS' });
  expect(await command('POST', `/listings/${id}/publish`, undefined, token)).toMatchObject({ status: 'SUCCESS' });
  return id;
}

type Found = { id: string; title: string; nightlyPrice: number | null; cancellationPolicy: string };

describe('The test catalogue, searched by a test account', () => {
  it('finds at least five listings in Avignon and in Aix-en-Provence, paid and free, sorted by price', async () => {
    const host = await account('catalogue-host@example.com', ['host']);
    const traveller = await account('catalogue-traveller@example.com', ['traveller']);
    for (const marked of [host, traveller])
      expect(await command('POST', `/admin/accounts/${marked.id}/mark-as-tester`, undefined, admin)).toMatchObject({
        status: 'SUCCESS',
      });
    const url = pathToFileURL(`${process.cwd()}/deployments/test/catalogue.mjs`).href;
    const { catalogue } = (await import(url)) as { catalogue: () => Spec[] };
    const towns = ['Avignon', 'Aix-en-Provence'];
    const specs = catalogue().filter(spec => towns.includes(spec.place.town));
    const ids = new Map<string, Spec>();
    for (const spec of specs) ids.set(await made(spec, host.token), spec);

    for (const town of towns) {
      const expected = specs.filter(spec => spec.place.town === town);
      let found: Found[] = [];
      for (let attempt = 0; attempt < 400 && found.length < expected.length; attempt++) {
        const read = await request(
          'GET',
          `/listings?city=${encodeURIComponent(town)}&sort=price`,
          undefined,
          traveller.token,
        );
        found = (await read.json()) as Found[];
        if (found.length < expected.length) await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(found.length).toBeGreaterThanOrEqual(5);
      expect(found.map(each => each.title).sort()).toEqual(expected.map(spec => spec.title).sort());
      // A listing hosted for free costs 0 a night, so it comes first by price.
      const prices = found.map(each => each.nightlyPrice ?? 0);
      expect(prices.some(price => price > 0)).toBe(true);
      expect(prices[0]).toBe(0);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
      expect(new Set(found.map(each => each.cancellationPolicy))).toEqual(new Set(['flexible', 'moderate', 'strict']));
    }

    for (const [id, spec] of ids) {
      if (spec.touristTax === null) continue;
      const page = (await (await request('GET', `/listings/${id}`, undefined, traveller.token)).json()) as {
        touristTax: number;
      };
      expect(page.touristTax).toBe(spec.touristTax);
    }
  });
});
