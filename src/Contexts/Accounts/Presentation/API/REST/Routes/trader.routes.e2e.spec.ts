import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host's trader information over HTTP (request 78): a professional host declares it, the listings it hosts show it to anyone who
 * can see them, and clearing it makes the host private again. A command is accepted at once and its outcome is followed at
 * /v1/operations/:id; a read answers at once.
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

/** Follows an operation to its outcome, as the one who sent it may. */
async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string }; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** Sends a command, and follows it to its outcome as a client does. */
async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Signs up (a command, followed to its outcome) and signs in. */
async function accountWith(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const GIVEN = {
  legalName: 'Acme Lodging Ltd',
  registrationNumber: 'RC-123456',
  address: '1 Rue de la Paix, 75002 Paris',
};

/** What is read back of GIVEN: no consumer mediator was named. */
const DECLARED = { ...GIVEN, mediator: null };

/** A consumer mediator, as a professional host names it (terms, article 6.9). */
const MEDIATOR = { name: 'Médiateur du tourisme et du voyage', website: 'https://www.mtv.travel' };

const flat = {
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const readTrader = (token?: string) => request('GET', '/hosts/me/trader', undefined, token);

describe('PUT /v1/hosts/me/trader', () => {
  it('a host declares its trader information, and reads it back as it declared it', async () => {
    const host = await accountWith('host.trader@example.com', ['host']);

    expect(await command('PUT', '/hosts/me/trader', GIVEN, host)).toMatchObject({ status: 'SUCCESS' });

    const read = await readTrader(host);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(DECLARED);
  });

  it('giving it again replaces what was declared before', async () => {
    const host = await accountWith('host.trader.again@example.com', ['host']);
    await command('PUT', '/hosts/me/trader', GIVEN, host);

    await command('PUT', '/hosts/me/trader', { ...GIVEN, legalName: 'Acme Hotels SAS' }, host);
    expect(await (await readTrader(host)).json()).toEqual({ ...DECLARED, legalName: 'Acme Hotels SAS' });
  });

  it('refuses a text that is blank or too long as the operation error, and keeps what was there', async () => {
    const host = await accountWith('host.trader.values@example.com', ['host']);
    await command('PUT', '/hosts/me/trader', GIVEN, host);

    expect(await command('PUT', '/hosts/me/trader', { ...GIVEN, legalName: '   ' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'TraderLegalNameLength',
    });
    expect(
      await command('PUT', '/hosts/me/trader', { ...GIVEN, registrationNumber: 'r'.repeat(51) }, host),
    ).toMatchObject({ status: 'ERROR', error: 'TraderRegistrationNumberLength' });
    expect(await command('PUT', '/hosts/me/trader', { ...GIVEN, address: 'a'.repeat(501) }, host)).toMatchObject({
      status: 'ERROR',
      error: 'TraderAddressLength',
    });
    expect(await (await readTrader(host)).json()).toEqual(DECLARED);
  });

  it('a host names its consumer mediator with it, trimmed, and giving it again without one removes it', async () => {
    const host = await accountWith('host.trader.mediator@example.com', ['host']);

    const named = { ...GIVEN, mediator: { name: `  ${MEDIATOR.name} `, website: `${MEDIATOR.website} ` } };
    expect(await command('PUT', '/hosts/me/trader', named, host)).toMatchObject({ status: 'SUCCESS' });
    expect(await (await readTrader(host)).json()).toEqual({ ...GIVEN, mediator: MEDIATOR });

    expect(await command('PUT', '/hosts/me/trader', { ...GIVEN, mediator: null }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await (await readTrader(host)).json()).toEqual(DECLARED);
  });

  it('refuses a mediator whose name is blank or too long, or whose website is not an https address, as the operation error', async () => {
    const host = await accountWith('host.trader.mediator.values@example.com', ['host']);
    await command('PUT', '/hosts/me/trader', { ...GIVEN, mediator: MEDIATOR }, host);

    expect(
      await command('PUT', '/hosts/me/trader', { ...GIVEN, mediator: { ...MEDIATOR, name: ' ' } }, host),
    ).toMatchObject({ status: 'ERROR', error: 'TraderMediatorNameLength' });
    expect(
      await command('PUT', '/hosts/me/trader', { ...GIVEN, mediator: { ...MEDIATOR, name: 'n'.repeat(201) } }, host),
    ).toMatchObject({ status: 'ERROR', error: 'TraderMediatorNameLength' });
    expect(
      await command(
        'PUT',
        '/hosts/me/trader',
        { ...GIVEN, mediator: { ...MEDIATOR, website: 'http://mtv.travel' } },
        host,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'TraderMediatorWebsite' });
    expect(
      await command(
        'PUT',
        '/hosts/me/trader',
        { ...GIVEN, mediator: { ...MEDIATOR, website: `https://mtv.travel/${'p'.repeat(300)}` } },
        host,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'TraderMediatorWebsite' });
    expect(await (await readTrader(host)).json()).toEqual({ ...GIVEN, mediator: MEDIATOR });
  });

  it('answers 400 to a mediator missing its website or of the wrong type', async () => {
    const host = await accountWith('host.trader.mediator.shape@example.com', ['host']);

    expect(
      (await request('PUT', '/hosts/me/trader', { ...GIVEN, mediator: { name: MEDIATOR.name } }, host)).status,
    ).toBe(400);
    expect((await request('PUT', '/hosts/me/trader', { ...GIVEN, mediator: 'MTV' }, host)).status).toBe(400);
  });

  it('refuses an account that is not a host as the operation error, and reads it as 403', async () => {
    const traveller = await accountWith('traveller.trader@example.com', ['traveller']);

    expect(await command('PUT', '/hosts/me/trader', GIVEN, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'NotAHost',
    });
    expect((await readTrader(traveller)).status).toBe(403);
  });

  it('answers 400 to a body missing a field, and 401 to a caller nobody signed in', async () => {
    const host = await accountWith('host.trader.shape@example.com', ['host']);

    expect(
      (await request('PUT', '/hosts/me/trader', { legalName: 'Acme', registrationNumber: 'RC-1' }, host)).status,
    ).toBe(400);
    expect((await request('PUT', '/hosts/me/trader', GIVEN)).status).toBe(401);
    expect((await readTrader()).status).toBe(401);
  });
});

describe('GET /v1/hosts/me/trader and POST /v1/hosts/me/trader/clear', () => {
  it('a private host reads 404, and clearing makes a declared host private again', async () => {
    const host = await accountWith('host.trader.private@example.com', ['host']);
    expect((await readTrader(host)).status).toBe(404);

    await command('PUT', '/hosts/me/trader', GIVEN, host);
    expect((await readTrader(host)).status).toBe(200);

    expect(await command('POST', '/hosts/me/trader/clear', undefined, host)).toMatchObject({ status: 'SUCCESS' });
    expect((await readTrader(host)).status).toBe(404);
  });

  it('refuses a traveller to clear, as the operation error', async () => {
    const traveller = await accountWith('traveller.trader.clear@example.com', ['traveller']);

    expect(await command('POST', '/hosts/me/trader/clear', undefined, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'NotAHost',
    });
  });
});

describe('GET /v1/listings/{id} shows the host trader information', () => {
  it('shows the host its trader information, and null while it is private', async () => {
    const host = await accountWith('host.trader.listing@example.com', ['host']);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;

    expect(await (await request('GET', `/listings/${id}`, undefined, host)).json()).toMatchObject({ trader: null });

    await command('PUT', '/hosts/me/trader', GIVEN, host);
    expect(await (await request('GET', `/listings/${id}`, undefined, host)).json()).toMatchObject({ trader: DECLARED });
  });

  it('shows the consumer mediator the host named to anyone who can see the listing', async () => {
    const host = await accountWith('host.trader.listing.mediator@example.com', ['host']);
    await command('PUT', '/hosts/me/trader', { ...GIVEN, mediator: MEDIATOR }, host);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    expect(await (await request('GET', `/listings/${id}`)).json()).toMatchObject({
      trader: { ...GIVEN, mediator: MEDIATOR },
    });
  });

  it('shows every listing of the host to anyone who can see it, and the change shows at once', async () => {
    const host = await accountWith('host.trader.everyone@example.com', ['host']);
    await command('PUT', '/hosts/me/trader', GIVEN, host);
    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    const traveller = await accountWith('traveller.trader.listing@example.com', ['traveller']);
    expect(await (await request('GET', `/listings/${id}`)).json()).toMatchObject({ id, trader: DECLARED });
    expect(await (await request('GET', `/listings/${id}`, undefined, traveller)).json()).toMatchObject({
      trader: GIVEN,
    });

    await command('POST', '/hosts/me/trader/clear', undefined, host);
    expect(await (await request('GET', `/listings/${id}`)).json()).toMatchObject({ id, trader: null });
  });
});

describe('Accounts → Listings', () => {
  it('finds the host the listing names by the id Accounts answered at sign-up, and shows its trader information', async () => {
    const email = 'host.trader.link@example.com';
    const signedUp = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
    const hostId = (await settled(((await signedUp.json()) as { operationId: string }).operationId))
      .result as unknown as string;
    expect(hostId).toEqual(expect.any(String));

    const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
    const host = ((await login.json()) as { token: string }).token;
    await command('PUT', '/hosts/me/trader', GIVEN, host);

    const id = ((await command('POST', '/listings', flat, host)).result as { id: string }).id;
    expect(await (await request('GET', `/listings/${id}`, undefined, host)).json()).toMatchObject({
      hostId,
      trader: GIVEN,
    });
  });
});
