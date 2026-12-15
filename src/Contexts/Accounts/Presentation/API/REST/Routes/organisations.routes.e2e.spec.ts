import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host creates an organisation, and its owner reads it and lists their organisations. Nobody else reads it.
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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as {
      status: string;
      result?: { id: string };
      error?: string;
    };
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

describe('Organisations: POST /v1/organisations, GET /v1/organisations/{id}, GET /v1/organisations/mine', () => {
  it('a host creates an organisation, which its owner reads with no listing in it', async () => {
    const host = await account('organisations-1@example.com', ['host']);

    const created = await command('POST', '/organisations', { name: 'Casa Azul' }, host);
    expect(created.status).toBe('SUCCESS');
    const id = created.result!.id;

    const read = await request('GET', `/organisations/${id}`, undefined, host);
    expect(read.status).toBe(200);
    const body = (await read.json()) as { id: string; name: string; ownerId: string; listingIds: string[] };
    expect(body.id).toBe(id);
    expect(body.name).toBe('Casa Azul');
    expect(body.listingIds).toEqual([]);
    expect(typeof body.ownerId).toBe('string');
  });

  it('refuses a traveller, and a name that is blank or too long, as the operation’s error', async () => {
    const traveller = await account('organisations-2@example.com', ['traveller']);
    const host = await account('organisations-3@example.com', ['host']);

    expect((await command('POST', '/organisations', { name: 'Casa' }, traveller)).status).toBe('ERROR');
    expect((await command('POST', '/organisations', { name: '   ' }, host)).status).toBe('ERROR');
    expect((await command('POST', '/organisations', { name: 'x'.repeat(101) }, host)).status).toBe('ERROR');
  });

  it('a body without a name is a 400 from the transport, and a caller nobody signed in is a 401', async () => {
    const host = await account('organisations-4@example.com', ['host']);

    expect((await request('POST', '/organisations', {}, host)).status).toBe(400);
    expect((await request('POST', '/organisations', { name: 'Casa' })).status).toBe(401);
    expect((await request('GET', '/organisations/mine')).status).toBe(401);
  });

  it('an organisation is read by its owner alone: anyone else is answered as if it did not exist', async () => {
    const host = await account('organisations-5@example.com', ['host']);
    const other = await account('organisations-6@example.com', ['host']);
    const id = (await command('POST', '/organisations', { name: 'Mar Alto' }, host)).result!.id;

    expect((await request('GET', `/organisations/${id}`, undefined, other)).status).toBe(404);
    expect((await request('GET', '/organisations/no-such-organisation', undefined, host)).status).toBe(404);
  });

  it('lists the organisations its owner holds, the most recently created first', async () => {
    const host = await account('organisations-7@example.com', ['host']);
    const first = (await command('POST', '/organisations', { name: 'First' }, host)).result!.id;
    const second = (await command('POST', '/organisations', { name: 'Second' }, host)).result!.id;

    const mine = (await (await request('GET', '/organisations/mine', undefined, host)).json()) as {
      id: string;
      name: string;
    }[];
    expect(mine.map(each => each.id)).toEqual([second, first]);
    expect(mine.map(each => each.name)).toEqual(['Second', 'First']);
  });

  it('tells no one but the owner whether an address has an account, when a member is added (ADR 155)', async () => {
    const host = await account('organisations-8@example.com', ['host']);
    const other = await account('organisations-9@example.com', ['host']);
    const id = (await command('POST', '/organisations', { name: 'Porto Seguro' }, host)).result!.id;

    for (const email of ['organisations-8@example.com', 'nobody-at-all@example.com']) {
      const added = await command('POST', `/organisations/${id}/members`, { email, role: 'viewer' }, other);
      expect(added).toMatchObject({ status: 'ERROR', error: 'NotTheOwner' });
    }
    const unknown = await command(
      'POST',
      `/organisations/${id}/members`,
      { email: 'nobody-at-all@example.com', role: 'viewer' },
      host,
    );
    expect(unknown).toMatchObject({ status: 'ERROR', error: 'NoAccountWithEmail' });
  });
});
