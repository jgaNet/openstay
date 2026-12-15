import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A listing an administrator verified is where it says it is (feature 70). Verifying is awaited and answers `{ id, verifiedAt }`;
 * a change of its city or its location undoes it; each verification is one audit entry (feature 67), read by the administrators.
 */
const ADMIN = 'listing-verification-admin@example.com';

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

const DESCRIPTION = {
  title: 'A place by the river',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

async function publishedListing(host: Person, description: typeof DESCRIPTION = DESCRIPTION): Promise<string> {
  const id = (await command('POST', '/listings', description, host.token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host.token);
  return id;
}

type ListingRead = { status: string; verified: boolean; verifiedAt: string | null; city: string; location: unknown };

async function read(id: string, token: string): Promise<{ status: number; body: ListingRead }> {
  const response = await request('GET', `/listings/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as ListingRead };
}

type AuditEntry = { action: string; subjectId: string; adminId: string; note: string | null; at: string };

/** The audit entries of a listing, read as an administrator; the reaction that writes them runs after the verification. */
async function auditOf(listingId: string, admin: Person): Promise<AuditEntry[]> {
  const response = await request('GET', `/admin/audit?subjectId=${listingId}`, undefined, admin.token);
  return (await response.json()) as AuditEntry[];
}

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The state expected never came');
}

describe('POST /admin/listings/{id}/verify (feature 70)', () => {
  it('verifies a listing once for an administrator, shows it verified, and writes one audit entry', async () => {
    const host = await account('lv-host-1@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const verified = await request(
      'POST',
      `/admin/listings/${listingId}/verify`,
      { note: 'Checked the deeds' },
      admin.token,
    );
    expect(verified.status).toBe(200);
    const { id, verifiedAt } = (await verified.json()) as { id: string; verifiedAt: string };
    expect(id).toBe(listingId);
    expect(new Date(verifiedAt).toISOString()).toBe(verifiedAt);

    expect(await read(listingId, host.token)).toMatchObject({
      status: 200,
      body: { verified: true, verifiedAt },
    });

    await eventually(async () => (await auditOf(listingId, admin)).length === 1);
    expect(await auditOf(listingId, admin)).toEqual([
      {
        id: expect.any(String),
        at: verifiedAt,
        adminId: admin.id,
        action: 'listing-verified',
        subjectId: listingId,
        note: 'Checked the deeds',
      },
    ]);

    const again = await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Again' }, admin.token);
    expect(again.status).toBe(422);
  });

  it('answers 403 to anyone but an administrator, and refuses a note outside 1 to 500 characters by name', async () => {
    const host = await account('lv-host-2@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Mine' }, host.token)).status).toBe(
      403,
    );
    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Mine' })).status).toBe(401);
    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: '' }, admin.token)).status).toBe(422);
    expect(
      (await request('POST', `/admin/listings/${listingId}/verify`, { note: 'x'.repeat(501) }, admin.token)).status,
    ).toBe(422);
    expect((await read(listingId, host.token)).body.verified).toBe(false);
    expect((await read(listingId, host.token)).body.verifiedAt).toBeNull();
  });

  it('refuses an archived listing, and answers 404 for a listing that does not exist', async () => {
    const host = await account('lv-host-3@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    await command('POST', `/listings/${listingId}/archive`, undefined, host.token);

    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Gone' }, admin.token)).status).toBe(
      422,
    );
    expect(
      (await request('POST', '/admin/listings/no-such-listing/verify', { note: 'None' }, admin.token)).status,
    ).toBe(404);
  });
});

describe('a change of address undoes the verification (feature 70)', () => {
  it('undoes it by a change of city and keeps it for the same city, without a new audit entry', async () => {
    const host = await account('lv-host-4@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin.token);

    await command('PUT', `/listings/${listingId}`, { ...DESCRIPTION, title: 'A bright place' }, host.token);
    expect((await read(listingId, host.token)).body).toMatchObject({ verified: true });

    await command('PUT', `/listings/${listingId}`, { ...DESCRIPTION, city: 'Lisbon' }, host.token);
    expect((await read(listingId, host.token)).body).toMatchObject({
      verified: false,
      verifiedAt: null,
      city: 'Lisbon',
    });

    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked again' }, admin.token);
    expect((await read(listingId, host.token)).body).toMatchObject({ verified: true });
    await eventually(async () => (await auditOf(listingId, admin)).length === 2);
    expect((await auditOf(listingId, admin)).map(entry => entry.note)).toEqual(['Checked', 'Checked again']);
  });

  it('undoes it by a change of location, and keeps it for the same location', async () => {
    const host = await account('lv-host-5@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin.token);

    await command('PUT', `/listings/${listingId}/location`, { latitude: 41.15, longitude: -8.61 }, host.token);
    expect((await read(listingId, host.token)).body).toMatchObject({ verified: false, verifiedAt: null });

    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin.token);
    await command('PUT', `/listings/${listingId}/location`, { latitude: 41.15, longitude: -8.61 }, host.token);
    expect((await read(listingId, host.token)).body).toMatchObject({ verified: true });
  });
});

/** The relationships a verification crosses, each proved through the API: the thing made in one context is found in the other by its id. */
describe('Accounts → Listings', () => {
  it('verifies a listing for an administrator Accounts made, and shows it to the host Accounts made, by the same id', async () => {
    const host = await account('lv-rel-host@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const created = await command('POST', '/listings', DESCRIPTION, host.token);
    const listingId = created.result!.id;

    const verified = await request(
      'POST',
      `/admin/listings/${listingId}/verify`,
      { note: 'Accounts relation' },
      admin.token,
    );
    expect(verified.status).toBe(200);
    expect((await verified.json()) as { id: string }).toMatchObject({ id: listingId });
    expect(await read(listingId, host.token)).toMatchObject({ status: 200, body: { verified: true } });
    expect(await (await request('GET', '/listings/mine', undefined, host.token)).json()).toEqual([
      expect.objectContaining({ id: listingId, hostId: host.id, verified: true }),
    ]);
  });
});

describe('Listings → Backoffice', () => {
  it('writes the entry of a verification, found through the audit log by the listing id the verification answered', async () => {
    const host = await account('lv-rel-host-b@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const verified = (await (
      await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Audit relation' }, admin.token)
    ).json()) as { id: string };
    await eventually(async () => (await auditOf(verified.id, admin)).length === 1);
    expect(await auditOf(verified.id, admin)).toMatchObject([
      { action: 'listing-verified', subjectId: listingId, adminId: admin.id, note: 'Audit relation' },
    ]);
  });
});

describe('Listings → Booking', () => {
  it('shows a verified listing in search by the id the listing was made with, and an unverified one unverified', async () => {
    const host = await account('lv-rel-host-c@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const city = `Verified-${Date.now()}`;
    const listingId = await publishedListing(host, { ...DESCRIPTION, city });
    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Search relation' }, admin.token);

    const found = (await (await request('GET', `/listings?city=${city}`)).json()) as {
      id: string;
      verified: boolean;
      verifiedAt: string | null;
    }[];
    expect(found).toMatchObject([{ id: listingId, verified: true, verifiedAt: expect.any(String) }]);
  });
});

describe('Moderation → Listings', () => {
  it('keeps a verification through an upheld report and its reinstatement, read by the listing id the report answered', async () => {
    const host = await account('lv-rel-host-d@example.com', ['host']);
    const traveller = await account('lv-rel-traveller-d@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);
    await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Moderation relation' }, admin.token);

    const reported = (await (
      await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token)
    ).json()) as {
      id: string;
    };
    await request('POST', `/admin/reports/${reported.id}/uphold`, { note: 'Upheld' }, admin.token);
    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');
    expect(await read(listingId, host.token)).toMatchObject({ body: { verified: true } });

    await request('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Cleared' }, admin.token);
    expect(await read(listingId, host.token)).toMatchObject({ body: { verified: true, status: 'published' } });
  });
});

describe('Listings → Backoffice', () => {
  it('verifies a listing through the API, and the audit log finds its entry by the listing id the verification answered', async () => {
    const host = await account('lb-host@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const verified = await request(
      'POST',
      `/admin/listings/${listingId}/verify`,
      { note: 'Checked the deeds' },
      admin.token,
    );
    expect(verified.status).toBe(200);
    const { id } = (await verified.json()) as { id: string };

    await eventually(async () => (await auditOf(id, admin)).length === 1);
    expect(await auditOf(id, admin)).toEqual([
      expect.objectContaining({
        action: 'listing-verified',
        subjectId: id,
        adminId: admin.id,
        note: 'Checked the deeds',
      }),
    ]);
  });
});

describe('Moderation → Listings', () => {
  it('finds a listing reported and upheld through the API suspended by moderation, which its host reads', async () => {
    const host = await account('ml-host@example.com', ['host']);
    const traveller = await account('ml-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host);

    const reported = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await reported.json()) as { id: string };
    expect((await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Upheld' }, admin.token)).status).toBe(
      200,
    );

    await eventually(async () => (await read(listingId, host.token)).body.status === 'suspended');
    const mine = (await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as {
      suspendedBy: string | null;
    };
    expect(mine.suspendedBy).toBe('moderation');
  });
});
