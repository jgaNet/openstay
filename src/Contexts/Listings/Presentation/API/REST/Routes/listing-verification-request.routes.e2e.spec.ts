import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A host asks for the verification of a listing with two documents, and an administrator decides on them (feature 106): the documents
 * are sent and replaced, the request is refused without both, the queue and the documents are read by an administrator and by nobody
 * else, a refusal carries its reason to the host and lets them ask again, and a verification closes the request; at either decision
 * the documents are gone. Each decision is one audit entry (feature 67).
 */
const ADMIN = 'listing-verification-request-admin@example.com';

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

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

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

const DESCRIPTION = {
  title: 'A place by the river',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

async function listing(host: Person, title = DESCRIPTION.title): Promise<string> {
  return (await command('POST', '/listings', { ...DESCRIPTION, title }, host.token)).result!.id as string;
}

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

/** Sends a document as the file itself, and answers the raw response: a 202 whose operation carries the document, or a refusal. */
const sendRaw = (listingId: string, query: string, bytes: Uint8Array, token?: string) =>
  fetch(`${api}/listings/${listingId}/verification-documents${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: Buffer.from(bytes),
  });

type DocumentRead = { id: string; kind: string; name: string; type: string; size: number; sentAt: string };

/** Sends a document and follows its operation. */
async function send(listingId: string, kind: string, name: string, bytes: Uint8Array, token: string): Promise<Settled> {
  const accepted = await sendRaw(listingId, `?kind=${kind}&name=${encodeURIComponent(name)}`, bytes, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type VerificationRead = {
  status: string;
  documents: DocumentRead[];
  requestedAt: string | null;
  refusalReason: string | null;
  refusedAt: string | null;
  verifiedAt: string | null;
};

async function verification(listingId: string, token?: string): Promise<{ status: number; body: VerificationRead }> {
  const response = await request('GET', `/listings/${listingId}/verification`, undefined, token);
  return { status: response.status, body: (await response.json()) as VerificationRead };
}

const document = (listingId: string, documentId: string, token?: string) =>
  fetch(`${api}/admin/listings/${listingId}/verification-documents/${documentId}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

type QueueItem = { listingId: string; title: string; hostId: string; requestedAt: string; documents: DocumentRead[] };
async function queue(token?: string): Promise<{ status: number; body: QueueItem[] }> {
  const response = await request('GET', '/admin/verification-requests', undefined, token);
  return { status: response.status, body: (await response.json()) as QueueItem[] };
}

/** A listing with both documents sent and its verification asked for. */
async function pendingListing(host: Person, title?: string): Promise<{ listingId: string; documents: DocumentRead[] }> {
  const listingId = await listing(host, title);
  await send(listingId, 'identity', 'passport.pdf', PDF, host.token);
  await send(listingId, 'home', 'bill.png', PNG, host.token);
  expect((await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).status).toBe(
    'SUCCESS',
  );
  return { listingId, documents: (await verification(listingId, host.token)).body.documents };
}

type AuditEntry = { action: string; subjectId: string; adminId: string; note: string | null; at: string };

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

describe('POST /listings/{id}/verification-documents (feature 106)', () => {
  it('keeps a document with its kind, name, type read from the bytes, size and time, and replaces one of the same kind', async () => {
    const host = await account('lvr-host-1@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await listing(host);

    expect((await verification(listingId, host.token)).body).toEqual({
      status: 'none',
      documents: [],
      requestedAt: null,
      refusalReason: null,
      refusedAt: null,
      verifiedAt: null,
    });

    const sent = await send(listingId, 'identity', 'passport.pdf', PNG, host.token);
    expect(sent.status).toBe('SUCCESS');
    expect(sent.result).toEqual({
      id: expect.any(String),
      kind: 'identity',
      name: 'passport.pdf',
      type: 'image/png',
      size: PNG.length,
      sentAt: expect.any(String),
    });
    const first = sent.result as DocumentRead;
    expect((await verification(listingId, host.token)).body).toMatchObject({ status: 'none', documents: [first] });

    const replaced = await send(listingId, 'identity', 'card.pdf', PDF, host.token);
    expect(replaced.status).toBe('SUCCESS');
    const second = replaced.result as DocumentRead;
    expect(second.id).not.toBe(first.id);
    expect((await verification(listingId, host.token)).body.documents).toEqual([
      expect.objectContaining({ id: second.id, kind: 'identity', name: 'card.pdf', type: 'application/pdf' }),
    ]);
    // The bytes of the document replaced are gone; the new one is read back as sent, by an administrator.
    expect((await document(listingId, first.id, admin.token)).status).toBe(404);
    const file = await document(listingId, second.id, admin.token);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual(Array.from(PDF));
  });

  it('refuses the kind, the type, the size and the name by their rule, and the shape of the query at once', async () => {
    const host = await account('lvr-host-2@example.com', ['host']);
    const listingId = await listing(host);

    expect(await send(listingId, 'passport', 'passport.pdf', PDF, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidVerificationDocumentKind',
    });
    expect(await send(listingId, 'identity', 'notes.txt', new TextEncoder().encode('hello'), host.token)).toMatchObject(
      {
        status: 'ERROR',
        error: 'UnsupportedVerificationDocumentType',
      },
    );
    expect(await send(listingId, 'identity', 'empty.pdf', new Uint8Array(0), host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidVerificationDocumentSize',
    });
    expect(await send(listingId, 'identity', '', PDF, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidVerificationDocumentName',
    });
    expect((await sendRaw(listingId, '?name=passport.pdf', PDF, host.token)).status).toBe(400);
    expect((await sendRaw(listingId, '?kind=identity&name=passport.pdf', PDF)).status).toBe(401);
    expect((await verification(listingId, host.token)).body.documents).toEqual([]);
  });

  it('is the host side who sends: a manager of the organisation may, a stranger and a viewer may not', async () => {
    const owner = await account('lvr-owner-3@example.com', ['host']);
    const manager = await account('lvr-manager-3@example.com', ['traveller']);
    const viewer = await account('lvr-viewer-3@example.com', ['traveller']);
    const stranger = await account('lvr-stranger-3@example.com', ['host']);
    const listingId = await listing(owner);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Azul' }, owner.token)).result!.id;
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'lvr-manager-3@example.com', role: 'manager' },
      owner.token,
    );
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'lvr-viewer-3@example.com', role: 'viewer' },
      owner.token,
    );

    expect((await send(listingId, 'identity', 'id.pdf', PDF, manager.token)).status).toBe('SUCCESS');
    expect(await send(listingId, 'home', 'bill.pdf', PDF, viewer.token)).toMatchObject({ error: 'NotYourListing' });
    expect(await send(listingId, 'home', 'bill.pdf', PDF, stranger.token)).toMatchObject({ error: 'NotYourListing' });
    expect(await send(listingId, 'home', 'bill.pdf', PDF, owner.token)).toMatchObject({ status: 'SUCCESS' });

    // The host side reads the state, a viewer included; a stranger finds nothing.
    expect((await verification(listingId, viewer.token)).body.documents).toHaveLength(2);
    expect((await verification(listingId, stranger.token)).status).toBe(404);
    expect(
      (await command('POST', `/listings/${listingId}/verification-request`, undefined, manager.token)).status,
    ).toBe('SUCCESS');
  });
});

describe('POST /listings/{id}/verification-request (feature 106)', () => {
  it('is refused without both kinds, made once they are sent, pending once, and read by the host side', async () => {
    const host = await account('lvr-host-4@example.com', ['host']);
    const listingId = await listing(host);

    expect(await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'VerificationDocumentMissing',
    });
    await send(listingId, 'identity', 'passport.pdf', PDF, host.token);
    expect(await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'VerificationDocumentMissing',
    });
    await send(listingId, 'home', 'bill.png', PNG, host.token);

    const requested = await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token);
    expect(requested.status).toBe('SUCCESS');
    expect(requested.result).toEqual({ id: listingId, requestedAt: expect.any(String) });
    const read = await verification(listingId, host.token);
    expect(read.body).toMatchObject({
      status: 'pending',
      requestedAt: requested.result!.requestedAt,
      refusalReason: null,
      refusedAt: null,
      verifiedAt: null,
    });
    expect(read.body.documents.map(each => [each.kind, each.name, each.type])).toEqual([
      ['identity', 'passport.pdf', 'application/pdf'],
      ['home', 'bill.png', 'image/png'],
    ]);

    expect(await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'VerificationRequestPending',
    });
    expect(await send(listingId, 'identity', 'again.pdf', PDF, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'VerificationRequestPending',
    });
    expect((await request('POST', `/listings/${listingId}/verification-request`)).status).toBe(401);
    expect((await request('GET', `/listings/${listingId}/verification`)).status).toBe(401);
    expect((await request('GET', '/listings/no-such-listing/verification', undefined, host.token)).status).toBe(404);
  });

  it('takes no request on a verified listing, nor on an archived one', async () => {
    const host = await account('lvr-host-5@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const verified = await listing(host);
    await request('POST', `/admin/listings/${verified}/verify`, { note: 'Checked' }, admin.token);
    expect(await send(verified, 'identity', 'id.pdf', PDF, host.token)).toMatchObject({
      error: 'ListingAlreadyVerified',
    });
    expect(await command('POST', `/listings/${verified}/verification-request`, undefined, host.token)).toMatchObject({
      error: 'ListingAlreadyVerified',
    });
    expect((await verification(verified, host.token)).body).toMatchObject({
      status: 'verified',
      verifiedAt: expect.any(String),
    });

    const archived = await listing(host);
    await command('POST', `/listings/${archived}/archive`, undefined, host.token);
    expect(await command('POST', `/listings/${archived}/verification-request`, undefined, host.token)).toMatchObject({
      error: 'ListingIsArchived',
    });
  });
});

describe('GET /admin/verification-requests and GET /admin/listings/{id}/verification-documents/{document} (feature 106)', () => {
  it('lists the requests pending, the oldest first, to an administrator, who alone reads the documents back', async () => {
    const host = await account('lvr-host-6@example.com', ['host']);
    const other = await account('lvr-host-6b@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const first = await pendingListing(host, 'The first asked');
    const second = await pendingListing(other, 'The second asked');

    const read = await queue(admin.token);
    expect(read.status).toBe(200);
    const ours = read.body.filter(item => [first.listingId, second.listingId].includes(item.listingId));
    expect(ours).toEqual([
      {
        listingId: first.listingId,
        title: 'The first asked',
        hostId: host.id,
        requestedAt: expect.any(String),
        documents: first.documents,
        // What an approval of a decision on it binds, and where its documents are read (ADR 117).
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
        documentsPage: expect.stringMatching(new RegExp(`/admin/verifications/#${first.listingId}$`)),
      },
      {
        listingId: second.listingId,
        title: 'The second asked',
        hostId: other.id,
        requestedAt: expect.any(String),
        documents: second.documents,
        // What an approval of a decision on it binds, and where its documents are read (ADR 117).
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
        documentsPage: expect.stringMatching(new RegExp(`/admin/verifications/#${second.listingId}$`)),
      },
    ]);
    expect((await queue()).status).toBe(401);
    expect((await queue(host.token)).status).toBe(403);

    const [identity, home] = first.documents;
    const file = await document(first.listingId, home.id, admin.token);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual(Array.from(PNG));
    expect((await document(first.listingId, identity.id, host.token)).status).toBe(403);
    expect((await document(first.listingId, identity.id)).status).toBe(401);
    expect((await document(first.listingId, 'no-such-document', admin.token)).status).toBe(404);
    expect((await document(second.listingId, identity.id, admin.token)).status).toBe(404);
  });
});

describe('POST /admin/listings/{id}/verification/refuse (feature 106)', () => {
  it('refuses with a reason the host reads, discards the documents, writes one audit entry, and takes a new request', async () => {
    const host = await account('lvr-host-7@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const { listingId, documents } = await pendingListing(host);

    const refused = await request(
      'POST',
      `/admin/listings/${listingId}/verification/refuse`,
      { reason: 'The bill is not at the address of the listing' },
      admin.token,
    );
    expect(refused.status).toBe(200);
    const { id, refusedAt } = (await refused.json()) as { id: string; refusedAt: string };
    expect(id).toBe(listingId);
    expect(new Date(refusedAt).toISOString()).toBe(refusedAt);

    expect((await verification(listingId, host.token)).body).toEqual({
      status: 'refused',
      documents: [],
      requestedAt: null,
      refusalReason: 'The bill is not at the address of the listing',
      refusedAt,
      verifiedAt: null,
    });
    for (const each of documents) expect((await document(listingId, each.id, admin.token)).status).toBe(404);
    expect((await queue(admin.token)).body.map(item => item.listingId)).not.toContain(listingId);

    await eventually(async () => (await auditOf(listingId, admin)).length === 1);
    expect(await auditOf(listingId, admin)).toEqual([
      {
        id: expect.any(String),
        at: refusedAt,
        adminId: admin.id,
        action: 'listing-verification-refused',
        subjectId: listingId,
        note: 'The bill is not at the address of the listing',
      },
    ]);

    // Refusing again finds nothing pending; the host sends other documents and asks again, and the refusal is left behind.
    expect(
      (await request('POST', `/admin/listings/${listingId}/verification/refuse`, { reason: 'Again' }, admin.token))
        .status,
    ).toBe(422);
    expect(await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).toMatchObject({
      error: 'VerificationDocumentMissing',
    });
    await send(listingId, 'identity', 'card.jpg', JPEG, host.token);
    expect((await verification(listingId, host.token)).body).toMatchObject({
      status: 'refused',
      documents: [expect.objectContaining({ kind: 'identity', type: 'image/jpeg' })],
    });
    await send(listingId, 'home', 'lease.pdf', PDF, host.token);
    expect((await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).status).toBe(
      'SUCCESS',
    );
    expect((await verification(listingId, host.token)).body).toMatchObject({
      status: 'pending',
      refusalReason: null,
      refusedAt: null,
    });
    expect((await queue(admin.token)).body.map(item => item.listingId)).toContain(listingId);
  });

  it('answers 403 to anyone but an administrator, 401 to nobody, 404 for no listing, and refuses a reason or a listing by name', async () => {
    const host = await account('lvr-host-8@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const { listingId } = await pendingListing(host);
    const refuse = (id: string, body: unknown, token?: string) =>
      request('POST', `/admin/listings/${id}/verification/refuse`, body, token);

    expect((await refuse(listingId, { reason: 'Mine' }, host.token)).status).toBe(403);
    expect((await refuse(listingId, { reason: 'Mine' })).status).toBe(401);
    expect((await refuse('no-such-listing', { reason: 'None' }, admin.token)).status).toBe(404);
    expect((await refuse(listingId, {}, admin.token)).status).toBe(400);
    const empty = await refuse(listingId, { reason: '' }, admin.token);
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: 'InvalidVerificationRefusalReason' });
    expect((await refuse(listingId, { reason: 'x'.repeat(501) }, admin.token)).status).toBe(422);

    const nothingPending = await refuse(await listing(host), { reason: 'Nothing asked' }, admin.token);
    expect(nothingPending.status).toBe(422);
    expect(await nothingPending.json()).toMatchObject({ error: 'VerificationRequestNotPending' });
    expect((await verification(listingId, host.token)).body.status).toBe('pending');
  });
});

describe('POST /admin/listings/{id}/verify closes a pending request (feature 106)', () => {
  it('verifies the listing, discards the documents, and leaves the queue', async () => {
    const host = await account('lvr-host-9@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const { listingId, documents } = await pendingListing(host);

    const verified = await request(
      'POST',
      `/admin/listings/${listingId}/verify`,
      { note: 'Papers match' },
      admin.token,
    );
    expect(verified.status).toBe(200);
    const { verifiedAt } = (await verified.json()) as { verifiedAt: string };

    expect((await verification(listingId, host.token)).body).toEqual({
      status: 'verified',
      documents: [],
      requestedAt: null,
      refusalReason: null,
      refusedAt: null,
      verifiedAt,
    });
    for (const each of documents) expect((await document(listingId, each.id, admin.token)).status).toBe(404);
    expect((await queue(admin.token)).body.map(item => item.listingId)).not.toContain(listingId);
    await eventually(async () => (await auditOf(listingId, admin)).length === 1);
    expect((await auditOf(listingId, admin))[0]).toMatchObject({ action: 'listing-verified', note: 'Papers match' });
  });
});

/** The relationships the refusal crosses, each proved through the API: the thing made in one context is found in the other by its id. */
describe('Accounts → Listings', () => {
  it('refuses a request for an administrator Accounts made, and the host Accounts made reads the reason, by the same listing id', async () => {
    const host = await account('lvr-rel-host-a@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const { listingId } = await pendingListing(host);

    const refused = await request(
      'POST',
      `/admin/listings/${listingId}/verification/refuse`,
      { reason: 'Accounts relation' },
      admin.token,
    );
    expect(refused.status).toBe(200);
    expect((await refused.json()) as { id: string }).toMatchObject({ id: listingId });
    expect((await verification(listingId, host.token)).body).toMatchObject({
      status: 'refused',
      refusalReason: 'Accounts relation',
    });
  });
});

describe('Listings → Backoffice', () => {
  it('writes the entry of a refusal, found through the audit log by the listing id the refusal answered', async () => {
    const host = await account('lvr-rel-host-b@example.com', ['host']);
    const admin = await account(ADMIN, ['traveller']);
    const { listingId } = await pendingListing(host);

    const refused = (await (
      await request(
        'POST',
        `/admin/listings/${listingId}/verification/refuse`,
        { reason: 'Audit relation' },
        admin.token,
      )
    ).json()) as { id: string };
    await eventually(async () => (await auditOf(refused.id, admin)).length === 1);
    expect(await auditOf(refused.id, admin)).toMatchObject([
      { action: 'listing-verification-refused', subjectId: listingId, adminId: admin.id, note: 'Audit relation' },
    ]);
  });
});
