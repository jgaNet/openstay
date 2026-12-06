import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A publication on an approval, over HTTP (ADR 100, ADR 119): the listing answers the digest that binds an approval of its
 * publication to its terms; a publication asked for with the approval waits for the person; granting runs it, as the host, on the
 * terms as they are — a term changed since fails the approval as a mismatch, given back, and tried again once the terms are back,
 * it publishes and the approval reads executed; from the web, a publication needs none.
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

type Settled = { status: string; error?: string; result?: { id: string } };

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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const flat = {
  title: 'A flat',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

type Listing = { id: string; status: string; nightlyPrice: number; digest: string };
const read = async (listingId: string, token: string): Promise<Listing> =>
  (await (await request('GET', `/listings/${listingId}`, undefined, token)).json()) as Listing;

const soon = () => new Date(Date.now() + 30 * 60_000).toISOString();
async function approvalFor(token: string, listingId: string, digest: string): Promise<string> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    { operation: 'PublishListing', intentionId: listingId, digest, expiresAt: soon() },
    token,
  );
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}

const publish = (token: string, listingId: string, approvalId?: string) =>
  command('POST', `/listings/${listingId}/publish`, approvalId ? { approvalId } : undefined, token);

type Approval = { id: string; status: string; result: unknown; error: { name: string; status: number } | null };
const approvalsOf = async (token: string): Promise<Approval[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as Approval[];
const approvalOf = async (token: string, id: string): Promise<Approval> =>
  (await (await request('GET', `/accounts/me/approvals/${id}`, undefined, token)).json()) as Approval;

describe('Accounts → Listings (Approvals)', () => {
  it('publishes on the approval the request answered, by its id, once the person granted it on the terms as they are', async () => {
    const host = await account('publish-approval-host-1@example.com', ['host']);
    const listingId = (await command('POST', '/listings', flat, host)).result!.id;

    const draft = await read(listingId, host);
    expect(draft).toMatchObject({ status: 'draft', nightlyPrice: 12000 });
    expect(draft.digest).toMatch(/^[0-9a-f]{64}$/);

    const approvalId = await approvalFor(host, listingId, draft.digest);
    expect(await publish(host, listingId, approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });

    // A term changed before the person granted: granting runs the publication, which finds the approval void for these terms; the
    // approval is failed by that rule, and given back.
    expect((await command('PUT', `/listings/${listingId}`, { ...flat, nightlyPrice: 15000 }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host)).status).toBe(
      'SUCCESS',
    );
    expect((await read(listingId, host)).status).toBe('draft');
    expect(await approvalOf(host, approvalId)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
      result: null,
    });

    // The terms back as approved, the person tries again: published, and the approval executed.
    expect((await command('PUT', `/listings/${listingId}`, flat, host)).status).toBe('SUCCESS');
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/retry`, undefined, host)).status).toBe(
      'SUCCESS',
    );
    const published = await read(listingId, host);
    expect(published.status).toBe('published');
    expect(published.digest).not.toBe(draft.digest);
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      error: null,
    });
    // It ran once: the approval is spent for a call made with it now.
    expect(await publish(host, listingId, approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });

    // A second publication is refused by name, approval or not; the listing reads as published.
    expect(await publish(host, listingId)).toMatchObject({ status: 'ERROR', error: 'ListingCannotBePublished' });
  });

  it('asks no approval from the web, and refuses a body of the wrong shape with 400', async () => {
    const host = await account('publish-approval-host-2@example.com', ['host']);
    const listingId = (await command('POST', '/listings', flat, host)).result!.id;
    expect((await request('POST', `/listings/${listingId}/publish`, { approvalId: 3 }, host)).status).toBe(400);
    expect((await publish(host, listingId)).status).toBe('SUCCESS');
    expect(await publish(host, listingId, 'nope')).toMatchObject({ status: 'ERROR', error: 'ApprovalNotFound' });
  });
});

describe('Accounts → Listings (Approvals: archiving)', () => {
  it('archives on the approval the request answered, by its id, once the person granted it; from the web none is asked', async () => {
    const host = await account('archive-approval-host-1@example.com', ['host']);
    const listingId = (await command('POST', '/listings', flat, host)).result!.id;
    const draft = await read(listingId, host);

    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      { operation: 'ArchiveListing', intentionId: listingId, digest: draft.digest, expiresAt: soon() },
      host,
    );
    expect(asked.status).toBe(201);
    const approvalId = ((await asked.json()) as { id: string }).id;
    const archive = (approval?: string) =>
      command('POST', `/listings/${listingId}/archive`, approval ? { approvalId: approval } : undefined, host);

    expect(await archive(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });
    // Granting archives it at once, as the host (ADR 119): the approval reads executed, and a call made with it runs nothing again.
    await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host);
    expect((await read(listingId, host)).status).toBe('archived');
    expect(await approvalOf(host, approvalId)).toMatchObject({ status: 'executed', result: null, error: null });
    expect(await archive(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });

    const other = (await command('POST', '/listings', flat, host)).result!.id;
    expect((await request('POST', `/listings/${other}/archive`, { approvalId: 3 }, host)).status).toBe(400);
    expect((await archive()).status).toBe('ERROR'); // archived already: refused by name, approval or not
    expect((await command('POST', `/listings/${other}/archive`, undefined, host)).status).toBe('SUCCESS');
  });
});
