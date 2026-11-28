import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { createApplication } from './createApplication';

/**
 * An upload is kept in the database the servers share: a file uploaded through one server is downloaded through another on the same
 * database, after a restart as well (feature 54, docs/adr/0044-the-state-is-kept-in-postgresql.md).
 */
const PDF = new TextEncoder().encode('%PDF-1.7\n' + 'kept on the database '.repeat(40));

const request = (base: string, method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(
  base: string,
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${base}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(base: string, method: string, path: string, body: unknown, token: string) {
  const accepted = await request(base, method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(base, ((await accepted.json()) as { operationId: string }).operationId, token);
}

async function signIn(base: string, email: string): Promise<string> {
  const login = await request(base, 'POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function download(base: string, id: string, token: string) {
  const response = await fetch(`${base}/attachments/${id}`, { headers: { authorization: `Bearer ${token}` } });
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

describe('the attachments a server keeps on the database it shares', () => {
  it('serves a file uploaded through one server from another, and after its restart, on the same database', async () => {
    const databaseUrl = await createEphemeralUrl();
    const email = 'kept-host@example.com';
    const travellerEmail = 'kept-traveller@example.com';

    const first = await createApplication({ databaseUrl });
    await first.start(0);
    const firstApi = `${first.address}/${first.apiPrefix}`;
    let fileId: string;
    try {
      await command(firstApi, 'POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] }, '');
      await command(
        firstApi,
        'POST',
        '/accounts',
        { email: travellerEmail, password: 'a-long-password', roles: ['traveller'] },
        '',
      );
      const hostToken = await signIn(firstApi, email);
      const travellerToken = await signIn(firstApi, travellerEmail);

      const listingId = (
        await command(
          firstApi,
          'POST',
          '/listings',
          {
            title: 'A place',
            city: 'Porto',
            capacity: 2,
            nightlyPrice: 10000,
            cleaningFee: 0,
            cancellationPolicy: 'flexible',
          },
          hostToken,
        )
      ).result!.id as string;
      await command(firstApi, 'POST', `/listings/${listingId}/publish`, undefined, hostToken);
      const conversationId = (
        await command(firstApi, 'POST', '/conversations', { listingId, text: 'Hello' }, travellerToken)
      ).result!.id as string;

      const uploaded = await fetch(`${firstApi}/conversations/${conversationId}/attachments?name=id.pdf`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${travellerToken}` },
        body: PDF,
      });
      expect(uploaded.status).toBe(201);
      fileId = ((await uploaded.json()) as { id: string }).id;
      await command(
        firstApi,
        'POST',
        `/conversations/${conversationId}/messages`,
        { text: 'My ID', attachmentIds: [fileId] },
        travellerToken,
      );
    } finally {
      await first.stop();
    }

    const second = await createApplication({ databaseUrl });
    await second.start(0);
    const secondApi = `${second.address}/${second.apiPrefix}`;
    try {
      const copy = await download(secondApi, fileId, await signIn(secondApi, email));
      expect(copy.status).toBe(200);
      expect(copy.type).toBe('application/pdf');
      expect(copy.bytes).toEqual(PDF);
    } finally {
      await second.stop();
    }
  });
});
