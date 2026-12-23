import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { PostgresProviderRequests } from './PostgresProviderRequests';

const NOW = new Date('2026-12-22T10:00:00.000Z');

/**
 * The journal of the requests sent to the provider under a key (ADR 206): a request with no certain answer is sent again under its key
 * for 23 hours, then held; an administrator releases it; what it notes outlives the transaction around it.
 */
describe('PostgresProviderRequests', () => {
  let database: PostgresDatabase;
  let journal: PostgresProviderRequests;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    journal = new PostgresProviderRequests(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  /** The request as if it had been first sent `hours` ago. */
  const sentAgo = (key: string, hours: number) =>
    database.run(
      `UPDATE provider_requests SET first_sent_at = now() - make_interval(hours => ?) WHERE idempotency_key = ?`,
      hours,
      key,
    );

  it('sends a request with no certain answer again under its key for 23 hours, then holds it and lists it held', async () => {
    expect(await journal.sending('refund:1', 'POST', '/v1/refunds')).toBe('send');
    await journal.answered('refund:1', 'ambiguous');
    await sentAgo('refund:1', 22);
    expect(await journal.sending('refund:1', 'POST', '/v1/refunds')).toBe('send');
    await journal.answered('refund:1', 'ambiguous');

    await sentAgo('refund:1', 24);
    expect(await journal.sending('refund:1', 'POST', '/v1/refunds')).toBe('held');
    expect(await journal.sending('refund:1', 'POST', '/v1/refunds')).toBe('held');

    const [held] = await journal.inFlight(10);
    expect(held).toMatchObject({ key: 'refund:1', method: 'POST', path: '/v1/refunds', attempts: 2, held: true });
    expect(held.outcome).toBe('held');
  });

  it('holds a request the process stopped sending, with no answer noted, once 23 hours have passed', async () => {
    expect(await journal.sending('payout:1', 'POST', '/v1/transfers')).toBe('send');
    await sentAgo('payout:1', 24);

    expect(await journal.sending('payout:1', 'POST', '/v1/transfers')).toBe('held');
  });

  it('never holds a request with a certain answer: what it did is known, and the domain decides', async () => {
    for (const [key, outcome] of [
      ['a', 'succeeded'],
      ['b', 'refused'],
      ['c', 'unreachable'],
    ] as const) {
      await journal.sending(key, 'POST', '/v1/refunds');
      await journal.answered(key, outcome);
      await sentAgo(key, 48);
      expect(await journal.sending(key, 'POST', '/v1/refunds')).toBe('send');
      await journal.answered(key, outcome);
    }
    expect(await journal.inFlight(10)).toEqual([]);
  });

  it('keeps what it noted when the transaction around it rolls back', async () => {
    const unitOfWork = new PostgresUnitOfWork(database);
    await unitOfWork.beginTransaction();
    await unitOfWork.within(() => journal.sending('refund:2', 'POST', '/v1/refunds'));
    await unitOfWork.rollbackTransaction();

    expect((await journal.inFlight(10)).map(each => each.key)).toEqual(['refund:2']);
  });

  it('releases a held request: the next send starts its 23 hours again, under the same key', async () => {
    await journal.sending('refund:3', 'POST', '/v1/refunds');
    await sentAgo('refund:3', 30);

    const request = (await journal.findByKey('refund:3'))!;
    expect(request.toSnapshot().held).toBe(true);
    expect(request.releaseHeld({ adminId: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    expect((await journal.save(request)).isSuccess()).toBe(true);

    expect(await journal.inFlight(10)).toEqual([]);
    expect(await journal.sending('refund:3', 'POST', '/v1/refunds')).toBe('send');
    expect((await journal.findByKey('refund:3'))!.toSnapshot()).toMatchObject({
      held: false,
      releasedBy: 'admin-1',
      releasedAt: NOW.toISOString(),
    });
  });

  it('refuses a release saved after another send of the request came between', async () => {
    await journal.sending('refund:4', 'POST', '/v1/refunds');
    await sentAgo('refund:4', 30);
    const request = (await journal.findByKey('refund:4'))!;
    await journal.sending('refund:4', 'POST', '/v1/refunds');

    request.releaseHeld({ adminId: 'admin-1', at: NOW });
    expect((await journal.save(request)).error).toMatchObject({ type: 'ConcurrencyConflict' });
  });

  describe('the expiry a Checkout Session key was first asked with (ADR 199, ADR 220)', () => {
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    const first = Math.floor(NOW.getTime() / 1000) + 3600;

    it('is the same on every copy of the API while its session is open, and a new one once it has expired', async () => {
      const otherCopy = new PostgresProviderRequests(database);
      expect(await journal.keep('checkout:1', NOW)).toBe(first);
      expect(await otherCopy.keep('checkout:1', at(60))).toBe(first);
      expect(await journal.keep('checkout:1', at(3599))).toBe(first);
      expect(await otherCopy.keep('checkout:1', at(3600))).toBe(first + 3600);
    });

    it('keeps one expiry when two copies ask the same key at once', async () => {
      const copies = [journal, new PostgresProviderRequests(database), new PostgresProviderRequests(database)];
      const kept = await Promise.all(copies.map((copy, i) => copy.keep('checkout:2', at(i))));
      expect(new Set(kept).size).toBe(1);
    });

    it('keeps each key apart, and forgets one once Stripe has forgotten it', async () => {
      expect(await journal.keep('checkout:3', NOW)).toBe(first);
      expect(await journal.keep('checkout:4', at(10))).toBe(first + 10);
      await journal.keep('checkout:5', at(24 * 3600 + 10));
      const keys = await database.all<{ idempotency_key: string }>(
        'SELECT idempotency_key FROM provider_checkout_expiries',
      );
      expect(keys.map(k => k.idempotency_key)).toEqual(['checkout:5']);
    });
  });
});
