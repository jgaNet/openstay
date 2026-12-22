import { Client } from 'pg';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresProviderRequests } from '@Contexts/Payments/Infrastructure/PostgresProviderRequests';
import { StripeApi } from '@Contexts/Payments/Infrastructure/StripeApi';

/**
 * For the suites: a request sent to Stripe the way the application sends one (ADR 206), through the Stripe client and its journal on
 * the suite's database, to a fake Stripe that answers as told: no request leaves the machine. A suite speaks HTTP to the application;
 * the requests it reconciles come from here, since no route sends one to a Stripe the suite controls.
 */
export async function sendToStripe(
  databaseUrl: string,
  key: string,
  answer: 'succeeded' | 'server error',
): Promise<'sent' | 'held'> {
  const database = await PostgresDatabase.open(databaseUrl);
  try {
    const journal = new PostgresProviderRequests(database);
    await database.attach();
    let sent = false;
    const stripe = new StripeApi(
      'sk_test_suite',
      async () => {
        sent = true;
        return answer === 'succeeded'
          ? new Response(JSON.stringify({ id: 're_suite' }), { status: 200 })
          : new Response(JSON.stringify({ error: { type: 'api_error' } }), { status: 500 });
      },
      undefined,
      undefined,
      journal,
    );
    await stripe.post('/v1/refunds', { amount: 1000 }, key);
    return sent ? 'sent' : 'held';
  } finally {
    await database.close();
  }
}

/** Moves the first send of the request under `key` back `hours` hours, as if it had been sent then. */
export async function sentHoursAgo(databaseUrl: string, key: string, hours: number): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(
      `UPDATE payments.provider_requests SET first_sent_at = now() - make_interval(hours => $1) WHERE idempotency_key = $2`,
      [hours, key],
    );
  } finally {
    await client.end();
  }
}
