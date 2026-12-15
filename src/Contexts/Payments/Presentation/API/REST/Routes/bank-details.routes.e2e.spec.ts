import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A host sets the bank details they are paid on directly, and the traveller of a booking whose payment is due reads them with the
 * booking's reference, a recent change flagged (ADR 72). The instructions are offered on a listing an administrator verified and on no
 * other (ADR 107): refused by name until then, refused again when a change of address undoes the verification (ADR 73); the host reads
 * on their bank details whether the direct transfer is offered to their travellers.
 */
const GB = 'GB82WEST12345698765432';
const DE = 'DE89370400440532013000';
const ADMIN = 'bank-details-admin@example.com';
/** Every account here signs up with it: setting bank details takes it (ADR 156). */
const PW = 'a-long-password';
const FARM = {
  title: 'A farm',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 9000,
  cleaningFee: 1000,
  cancellationPolicy: 'flexible',
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    jobsIntervalSeconds: 1,
    adminEmails: ADMIN,
  });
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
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

async function account(email: string, roles: string[]): Promise<string> {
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

describe('Direct payment instructions (ADR 72)', () => {
  it('shows the host current bank details to the traveller of a due booking, and to nobody else', async () => {
    const host = await account('host-bank-details-e2e@example.com', ['host']);
    const traveller = await account('traveller-bank-details-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-bank-details-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    // Nothing to read while the host has none; a non-host has none to set.
    expect((await request('GET', '/hosts/me/bank-details', undefined, host)).status).toBe(404);
    const refused = await command(
      'PUT',
      '/hosts/me/bank-details',
      { iban: GB, holder: 'Ana', password: PW },
      traveller,
    );
    expect(refused).toMatchObject({ status: 'ERROR', error: 'NotAHost' });
    // The shape is the transport's: the value is the domain's.
    expect((await request('PUT', '/hosts/me/bank-details', { iban: GB }, host)).status).toBe(400);
    // The current password is part of the shape (ADR 156): without it, a 400.
    expect((await request('PUT', '/hosts/me/bank-details', { iban: GB, holder: 'Ana' }, host)).status).toBe(400);
    expect(
      await command(
        'PUT',
        '/hosts/me/bank-details',
        { iban: 'GB82WEST12345698765433', holder: 'Ana', password: PW },
        host,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidIban' });
    expect(
      await command('PUT', '/hosts/me/bank-details', { iban: GB, holder: '   ', password: PW }, host),
    ).toMatchObject({
      status: 'ERROR',
      error: 'InvalidHolder',
    });

    const listingId = (await command('POST', '/listings', FARM, host)).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-10-02', checkOut: '2027-10-04', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const path = `/bookings/${bookingId}/payment-instructions`;

    // The host has set nothing yet.
    expect((await request('GET', path, undefined, traveller)).status).toBe(404);

    expect(
      (
        await command(
          'PUT',
          '/hosts/me/bank-details',
          { iban: 'gb82 west 1234 5698 7654 32', holder: 'Ana Host', password: PW },
          host,
        )
      ).status,
    ).toBe('SUCCESS');
    const mine = (await (await request('GET', '/hosts/me/bank-details', undefined, host)).json()) as Record<
      string,
      string
    >;
    // Nobody has checked the listing yet: the host reads that the direct transfer is not offered, and why.
    expect(mine).toMatchObject({
      iban: GB,
      holder: 'Ana Host',
      directTransferOffered: false,
      directTransferReason: 'no-verified-listing',
    });

    // The instructions exist, and are refused by name on a listing no administrator verified; the 404 cases come first.
    const notOffered = await request('GET', path, undefined, traveller);
    expect(notOffered.status).toBe(403);
    expect(await notOffered.json()).toMatchObject({ error: 'DirectTransferNotOffered' });
    expect((await request('GET', path, undefined, host)).status).toBe(404);
    expect((await request('GET', path, undefined, stranger)).status).toBe(404);
    expect((await request('GET', path)).status).toBe(401);

    expect(
      (await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked the deeds' }, admin)).status,
    ).toBe(200);
    expect(await (await request('GET', '/hosts/me/bank-details', undefined, host)).json()).toMatchObject({
      directTransferOffered: true,
      directTransferReason: null,
    });

    const read = await request('GET', path, undefined, traveller);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ iban: GB, holder: 'Ana Host', reference: bookingId, changedRecently: true });

    // Not the host, not a stranger, not nobody.
    expect((await request('GET', path, undefined, host)).status).toBe(404);
    expect((await request('GET', path, undefined, stranger)).status).toBe(404);
    expect((await request('GET', path)).status).toBe(401);

    // The same IBAN again, with a new holder, keeps the instant; another IBAN is read as it is now.
    await command('PUT', '/hosts/me/bank-details', { iban: GB, holder: 'Ana H.', password: PW }, host);
    const again = (await (await request('GET', '/hosts/me/bank-details', undefined, host)).json()) as Record<
      string,
      string
    >;
    expect(again).toMatchObject({ iban: GB, holder: 'Ana H.', changedAt: mine.changedAt });
    await command('PUT', '/hosts/me/bank-details', { iban: DE, holder: 'Ana H.', password: PW }, host);
    expect(await (await request('GET', path, undefined, traveller)).json()).toEqual({
      iban: DE,
      holder: 'Ana H.',
      reference: bookingId,
      changedRecently: true,
    });

    // A change of city undoes the verification (ADR 73), and closes the direct transfer again until an administrator checks it.
    expect((await command('PUT', `/listings/${listingId}`, { ...FARM, city: 'Porto' }, host)).status).toBe('SUCCESS');
    const closed = await request('GET', path, undefined, traveller);
    expect(closed.status).toBe(403);
    expect(await closed.json()).toMatchObject({ error: 'DirectTransferNotOffered' });
    expect(await (await request('GET', '/hosts/me/bank-details', undefined, host)).json()).toMatchObject({
      directTransferOffered: false,
      directTransferReason: 'no-verified-listing',
    });
    expect(
      (await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked again' }, admin)).status,
    ).toBe(200);
    expect((await request('GET', path, undefined, traveller)).status).toBe(200);

    // Once the host declares it paid, the instructions no longer exist.
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe('SUCCESS');
    expect((await request('GET', path, undefined, traveller)).status).toBe(404);
  });
});

describe('Accounts → Payments', () => {
  it('Accounts → Payments: the host Accounts made is the one Payments lets set bank details, and a traveller is refused', async () => {
    const accepted = await request('POST', '/accounts', {
      email: 'host-link-bank-details-e2e@example.com',
      password: 'a-long-password',
      roles: ['host'],
    });
    await settled(((await accepted.json()) as { operationId: string }).operationId);
    const login = await request('POST', '/accounts/login', {
      email: 'host-link-bank-details-e2e@example.com',
      password: 'a-long-password',
    });
    const host = ((await login.json()) as { token: string }).token;
    const me = (await (await request('GET', '/accounts/me', undefined, host)).json()) as { id: string };
    expect(me.id).toEqual(expect.any(String));

    expect(
      (await command('PUT', '/hosts/me/bank-details', { iban: GB, holder: 'Ana', password: PW }, host)).status,
    ).toBe('SUCCESS');
    expect(await (await request('GET', '/hosts/me/bank-details', undefined, host)).json()).toMatchObject({ iban: GB });

    const traveller = await account('traveller-link-bank-details-e2e@example.com', ['traveller']);
    expect(
      await command('PUT', '/hosts/me/bank-details', { iban: GB, holder: 'Ana', password: PW }, traveller),
    ).toMatchObject({
      status: 'ERROR',
      error: 'NotAHost',
    });
  });
});
