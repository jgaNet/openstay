import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { createApplication } from './createApplication';

/** The database a server keeps its state in, across a restart of the server (docs/adr/0044-the-state-is-kept-in-postgresql.md). */
async function settled(api: string, operationId: string): Promise<{ status: string }> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const body = (await (await fetch(`${api}/operations/${operationId}`)).json()) as { status: string };
    if (body.status && body.status !== 'PENDING' && body.status !== 'SENT') return body;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`operation ${operationId} never settled`);
}

describe('the database a server keeps its state in', () => {
  it('finds every account and every operation after a restart on the same database', async () => {
    const databaseUrl = await createEphemeralUrl();

    const first = await createApplication({ databaseUrl });
    await first.start(0);
    const firstApi = `${first.address}/${first.apiPrefix}`;
    const accepted = await fetch(`${firstApi}/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'frank@example.com', password: 'a-long-password', roles: ['host', 'traveller'] }),
    });
    const { operationId } = (await accepted.json()) as { operationId: string };
    expect((await settled(firstApi, operationId)).status).toBe('SUCCESS');
    await first.stop();

    const second = await createApplication({ databaseUrl });
    await second.start(0);
    const secondApi = `${second.address}/${second.apiPrefix}`;
    try {
      const operation = await fetch(`${secondApi}/operations/${operationId}`);
      expect(await operation.json()).toMatchObject({ status: 'SUCCESS' });

      const login = await fetch(`${secondApi}/accounts/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'frank@example.com', password: 'a-long-password' }),
      });
      expect(login.status).toBe(200);
    } finally {
      await second.stop();
    }
  }, 30_000);
});
