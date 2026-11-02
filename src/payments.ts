import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { all, Database, one, Row, run, transaction } from './db';
import { Caller, forbidden, notFound, Refused, signedIn } from './http';
import { Json, PaymentProvider, signedBy } from './provider';

export interface PaymentSettings {
  provider: PaymentProvider;
  webhookSecret: string | undefined;
  /** Wakes the work nobody asks for (request 30), after something it acts on was recorded. */
  wake: () => void;
}

/** A webhook, as the provider sends it (request 26). */
export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: Json;
}

const ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'];

export const host = async (db: Database, request: FastifyRequest): Promise<Caller> => {
  const caller = await signedIn(db, request);
  if (!caller.roles.includes('host')) throw forbidden('not-a-host');
  return caller;
};

const presentAccount = (row: Row) => ({ id: row.id, status: row.status, onboardingUrl: row.onboarding_url });

/**
 * What a valid webhook changes, in the transaction that records it as handled: each event is handled
 * once, whatever how often it comes. An event about something OpenStay does not know changes nothing.
 */
async function handle(db: Database, event: ProviderEvent) {
  const data = event.data;
  if (event.type === 'account.updated') {
    const status = String(data.status);
    if (!ACCOUNT_STATUSES.includes(status)) return;
    // Only the provider changes an account's status; an older word than the one kept changes nothing.
    await run(
      db,
      `UPDATE payout_accounts SET status = ?, status_since = ? WHERE (provider_id = ? OR (provider_id IS NULL AND host_id = ?))
         AND status_since <= ?`,
      status,
      event.created,
      String(data.id),
      String(data.reference),
      event.created,
    );
  }
}

/** Payout accounts (request 26) and the provider's webhooks. */
export function paymentRoutes(app: FastifyInstance, db: Database, settings: PaymentSettings) {
  const { provider } = settings;

  app.post('/hosts/me/payout-account', async request => {
    const caller = await host(db, request);
    const account = await transaction(db, async () => {
      const existing = await one(db, 'SELECT * FROM payout_accounts WHERE host_id = ?', caller.id);
      if (existing) return existing;
      const id = randomUUID();
      await run(
        db,
        'INSERT INTO payout_accounts (host_id, id, created_at) VALUES (?, ?, ?)',
        caller.id,
        id,
        Date.now(),
      );
      return { id, provider_id: null } as Row;
    });
    if (!account.provider_id) {
      // The same key for the same account: asking again, or after a crash, opens no second one.
      const answer = await provider.post('/accounts', { reference: caller.id }, `account-${String(account.id)}`);
      if (answer.status !== 201 && answer.status !== 200) throw new Refused(503, 'provider-unavailable');
      await run(
        db,
        'UPDATE payout_accounts SET provider_id = ?, onboarding_url = ? WHERE host_id = ? AND provider_id IS NULL',
        String(answer.body.id),
        String(answer.body.onboardingUrl),
        caller.id,
      );
    }
    return presentAccount((await one(db, 'SELECT * FROM payout_accounts WHERE host_id = ?', caller.id))!);
  });

  app.get('/hosts/me/payout-account', async request => {
    const caller = await host(db, request);
    const account = await one(
      db,
      'SELECT * FROM payout_accounts WHERE host_id = ? AND provider_id IS NOT NULL',
      caller.id,
    );
    if (!account) throw notFound();
    return presentAccount(account);
  });

  // The webhook's signature is over the body as sent: it is read as text, and parsed once believed.
  void app.register(async scoped => {
    scoped.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));
    scoped.post('/payments/webhook', async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      if (!signedBy(settings.webhookSecret, request.headers['provider-signature'], raw))
        return reply.code(400).send({ error: 'invalid-signature' });
      let event: ProviderEvent;
      try {
        event = JSON.parse(raw) as ProviderEvent;
      } catch {
        return reply.code(400).send({ error: 'invalid-body' });
      }
      if (typeof event?.id !== 'string' || typeof event.type !== 'string' || typeof event.data !== 'object')
        return reply.code(400).send({ error: 'invalid-event' });
      await transaction(db, async () => {
        const seen = await all(db, 'SELECT id FROM webhook_events WHERE id = ?', event.id);
        if (seen.length > 0) return;
        await run(
          db,
          'INSERT INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)',
          event.id,
          event.type,
          Date.now(),
        );
        await handle(db, { ...event, created: Number(event.created) || 0, data: event.data ?? {} });
      });
      settings.wake();
      return reply.code(200).send({ received: true });
    });
  });
}
