import { randomUUID } from 'node:crypto';
import { serialize } from 'node:v8';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { createApplication } from './createApplication';

/**
 * A command accepted with a 202 is stored before the answer, and forgotten once decided; one whose process stopped before deciding
 * it is run by the next process to start, under the id the client follows (ADR 219), over HTTP and on PostgreSQL.
 */

type OutgoingEmail = { to: string; subject: string };
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function settled(api: string, operationId: string): Promise<{ status: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`);
    if (response.status === 200) {
      const body = (await response.json()) as { status: string };
      if (body.status !== 'PENDING' && body.status !== 'SENT') return body;
    }
    await sleep(10);
  }
  throw new Error(`operation ${operationId} never settled`);
}

const stored = async (databaseUrl: string) => {
  const database = await PostgresDatabase.open(databaseUrl);
  try {
    return (await database.all<{ id: string }>('SELECT id FROM architecture.commands')).map(row => row.id);
  } finally {
    await database.close();
  }
};

describe('Durable commands (ADR 219)', () => {
  it('forgets a command once decided, and runs at the next start one whose process stopped before deciding it', async () => {
    const databaseUrl = await createEphemeralUrl();
    const sent: OutgoingEmail[] = [];
    const mailer = async (email: unknown) => void sent.push(email as OutgoingEmail);
    const email = 'lost-reset@example.com';

    const first = await createApplication({ databaseUrl, mailer, mailFrom: 'Akoste <akoste@exostic.test>' });
    await first.start(0);
    const firstApi = `${first.address}/${first.apiPrefix}`;
    try {
      const signUp = await fetch(`${firstApi}/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'a-long-password', roles: ['traveller'], language: 'fr' }),
      });
      expect((await settled(firstApi, ((await signUp.json()) as { operationId: string }).operationId)).status).toBe(
        'SUCCESS',
      );
      // A command without a secret, accepted, decided, then forgotten.
      const asked = await fetch(`${firstApi}/accounts/password/reset-request`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.com' }),
      });
      expect(asked.status).toBe(202);
      const { operationId } = (await asked.json()) as { operationId: string };
      expect((await settled(firstApi, operationId)).status).toBe('SUCCESS');
      await first.getEventBus().idle?.();
      await sleep(50);
      expect(await stored(databaseUrl)).toEqual([]);
    } finally {
      await first.stop();
    }

    // A process accepted the request and stopped before running it: the command is stored, its claim lapsed, nothing decided.
    const lost = randomUUID();
    const database = await PostgresDatabase.open(databaseUrl);
    await database.run(
      `INSERT INTO architecture.commands (id, name, payload, trace_id, auth, claimed_by, claimed_until)
       VALUES (?, 'RequestPasswordResetCommandEvent', ?, 'trace-lost', '{}', 'stopped-process', now() - interval '1 second')`,
      lost,
      serialize({ email }),
    );
    await database.close();

    const second = await createApplication({ databaseUrl, mailer, mailFrom: 'Akoste <akoste@exostic.test>' });
    await second.start(0);
    const secondApi = `${second.address}/${second.apiPrefix}`;
    try {
      expect(await settled(secondApi, lost)).toMatchObject({ status: 'SUCCESS' });
      for (let attempt = 0; attempt < 400 && !sent.some(mail => mail.to === email); attempt++) await sleep(10);
      expect(sent.filter(mail => mail.to === email).map(mail => mail.subject)).toContain(
        'Choisir un nouveau mot de passe',
      );
      await second.getEventBus().idle?.();
      await sleep(50);
      expect(await stored(databaseUrl)).toEqual([]);
    } finally {
      await second.stop();
    }
  }, 60_000);
});
