import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A host proposes a setting the list lacks (ADR 124): it shows on their listing at once, waits in the administrators' queue once for
 * every listing that proposed the same words, and is accepted, merged or refused by an administrator, decided at once; the decision
 * reaches every listing that proposed it, and the host is emailed.
 */
const ADMIN = 'setting-proposals-admin@example.com';
// Every run proposes words of its own: a decision holds for every later proposal of the same words.
const RUN =
  Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .slice(0, 6) || 'run';

const offered: unknown[] = [];
let service: Server;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      offered.push(JSON.parse(body));
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    notifyUrl,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => service.close(resolve));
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

type Settled = { status: string; result?: { id: string }; error?: unknown };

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

const CITY = `Proposeville ${RUN}`;

async function publishedListing(host: Person, title: string): Promise<string> {
  const description = {
    title,
    city: CITY,
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', description, host.token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host.token);
  return id;
}

const propose = (listingId: string, wording: string, family: string, host: Person) =>
  command('POST', `/listings/${listingId}/setting-proposals`, { wording, family }, host.token);

type Waiting = { id: string; wording: string; family: string; digest: string; listings: { id: string }[] };

async function queue(admin: Person): Promise<Waiting[]> {
  const response = await request('GET', '/admin/setting-proposals', undefined, admin.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Waiting[];
}

async function listing(id: string, token: string) {
  return (await (await request('GET', `/listings/${id}`, undefined, token)).json()) as {
    settings: string[];
    proposedSettings: { wording: string; family: string }[];
  };
}

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return read();
}

let admin: Person;
let host: Person;
let other: Person;
beforeAll(async () => {
  admin = await account(ADMIN, ['traveller']);
  host = await account(`sp-host-${RUN}@example.com`, ['host']);
  other = await account(`sp-other-${RUN}@example.com`, ['host']);
});

describe('a host proposes a setting (ADR 124)', () => {
  it('shows it on the listing at once, and waits once in the queue for every listing that proposed the same words', async () => {
    const first = await publishedListing(host, 'A hut on stilts');
    const second = await publishedListing(other, 'Another hut on stilts');

    expect((await propose(first, `Maison sur pilotis ${RUN}`, 'place', host)).status).toBe('SUCCESS');
    expect((await propose(second, `maison-sur-PILOTIS-${RUN}`, 'place', other)).status).toBe('SUCCESS');
    expect((await listing(first, host.token)).proposedSettings).toEqual([
      { wording: `Maison sur pilotis ${RUN}`, family: 'place' },
    ]);

    const waiting = await until(
      () => queue(admin),
      items => items.some(each => each.wording.endsWith(RUN) && each.listings.length === 2),
    );
    const entry = waiting.find(each => each.wording === `Maison sur pilotis ${RUN}`)!;
    expect(entry.family).toBe('place');
    expect(entry.listings.map(each => each.id).sort()).toEqual([first, second].sort());
    expect(entry.digest).toEqual(expect.any(String));
  });

  it('refuses words already listed, a fourth waiting proposal and a family outside the four', async () => {
    const id = await publishedListing(host, 'A busy place');
    const refused = (words: string, family = 'place') => propose(id, words, family, host);

    expect((await refused('Bord de mer', 'surroundings')).error).toBe('SettingAlreadyListed');
    expect((await refused(`Une ${RUN}`, 'moon')).error).toBe('UnknownSettingFamily');
    for (const words of [`Un ${RUN}`, `Deux ${RUN}`, `Trois ${RUN}`]) {
      expect((await refused(words)).status).toBe('SUCCESS');
    }
    expect((await refused(`Quatre ${RUN}`)).error).toBe('TooManySettingProposals');
  });

  it('keeps the queue and the decisions to administrators', async () => {
    expect((await request('GET', '/admin/setting-proposals', undefined, host.token)).status).toBe(403);
    expect((await request('GET', '/admin/setting-proposals')).status).toBe(401);
    const waiting = await queue(admin);
    const decided = await request(
      'POST',
      `/admin/setting-proposals/${waiting[0].id}/refuse`,
      { reason: 'No' },
      host.token,
    );
    expect(decided.status).toBe(403);
  });
});

describe('an administrator decides a proposal (ADR 124)', () => {
  it('accepts it: every listing that proposed it has it, the list has it, a search finds it, the host is emailed', async () => {
    const id = await publishedListing(host, 'A lagoon cabin');
    const words = `Cabane lagune ${RUN}`;
    await propose(id, words, 'place', host);
    const entry = (
      await until(
        () => queue(admin),
        items => items.some(each => each.wording === words),
      )
    ).find(each => each.wording === words)!;

    const name = `lagoon-cabin-${RUN}`;
    const accepted = await request(
      'POST',
      `/admin/setting-proposals/${entry.id}/accept`,
      { name, family: 'place', labels: { fr: 'Cabane sur la lagune', en: 'Lagoon cabin' } },
      admin.token,
    );
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ id: entry.id, outcome: 'accepted', setting: name });

    const settled = await until(
      () => listing(id, host.token),
      read => read.settings.includes(name),
    );
    expect(settled.proposedSettings).toEqual([]);

    const listed = (await (await request('GET', '/listing-settings')).json()) as unknown;
    expect(JSON.stringify(listed)).toContain(name);

    const found = (await (
      await request('GET', `/listings?city=${encodeURIComponent(CITY)}&settings=${name}`)
    ).json()) as { id: string }[];
    expect(found.map(each => each.id)).toEqual([id]);

    // The same words, later and by another host, are the setting already listed.
    const later = await publishedListing(other, 'A later lagoon cabin');
    expect((await propose(later, `cabane-LAGUNE-${RUN}`, 'place', other)).error).toBe('SettingAlreadyListed');

    // A decision is taken once.
    const again = await request('POST', `/admin/setting-proposals/${entry.id}/refuse`, { reason: 'No' }, admin.token);
    expect(again.status).toBe(422);
    expect(((await again.json()) as { error: string }).error).toBe('SettingProposalAlreadyDecided');

    const emailed = await until(
      async () => offered.map(each => JSON.stringify(each)),
      all => all.some(each => each.includes(words)),
    );
    expect(emailed.some(each => each.includes(words))).toBe(true);
  });

  it('merges it into a setting of the list, and refuses another: the refused words are refused at once later', async () => {
    const id = await publishedListing(host, 'A lake house');
    const merged = `Au bord du lac ${RUN}`;
    const refused = `Igloo ${RUN}`;
    await propose(id, merged, 'surroundings', host);
    await propose(id, refused, 'place', host);
    const items = await until(
      () => queue(admin),
      all => [merged, refused].every(words => all.some(each => each.wording === words)),
    );
    const idOf = (words: string) => items.find(each => each.wording === words)!.id;

    const unknown = await request(
      'POST',
      `/admin/setting-proposals/${idOf(merged)}/merge`,
      { into: 'volcano' },
      admin.token,
    );
    expect(unknown.status).toBe(422);
    expect(((await unknown.json()) as { error: string }).error).toBe('UnknownSetting');

    expect(
      (await request('POST', `/admin/setting-proposals/${idOf(merged)}/merge`, { into: 'lakeside' }, admin.token))
        .status,
    ).toBe(200);
    expect(
      (
        await request(
          'POST',
          `/admin/setting-proposals/${idOf(refused)}/refuse`,
          { reason: 'Not a setting' },
          admin.token,
        )
      ).status,
    ).toBe(200);

    const read = await until(
      () => listing(id, host.token),
      each => each.proposedSettings.length === 0,
    );
    expect(read.settings).toEqual(['lakeside']);

    const later = await publishedListing(other, 'Another igloo');
    expect((await propose(later, refused, 'place', other)).error).toBe('SettingRefused');
  });
});
