import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresPromotionCodeMisses } from './PostgresPromotionCodeMisses';

describe('The wrong promotion codes of the day, in the database (ADR 159)', () => {
  let url: string;
  let database: PostgresDatabase;
  let misses: PostgresPromotionCodeMisses;

  beforeEach(async () => {
    url = await createEphemeralUrl();
    database = await PostgresDatabase.open(url);
    misses = new PostgresPromotionCodeMisses(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  const ana = { listingId: 'l1', by: 'ana', day: '2026-12-16' };
  const anonymous = { listingId: 'l1', by: null, day: '2026-12-16' };

  it('counts by listing, guesser and day', async () => {
    await misses.add(ana);
    await misses.add(ana);
    await misses.add(anonymous);
    expect(await misses.count(ana)).toBe(2);
    expect(await misses.count(anonymous)).toBe(1);
    expect(await misses.count({ ...ana, listingId: 'l2' })).toBe(0);
    expect(await misses.count({ ...ana, by: 'ben' })).toBe(0);
  });

  it('starts every day from none, and forgets the days before the one counted', async () => {
    await misses.add(ana);
    const tomorrow = { ...ana, day: '2026-12-17' };
    expect(await misses.count(tomorrow)).toBe(0);
    await misses.add(tomorrow);
    expect(await misses.count(tomorrow)).toBe(1);
    expect(await misses.count(ana)).toBe(0);
  });

  it('keeps a miss counted while the refused quote’s transaction rolls back', async () => {
    const refused = new PostgresUnitOfWork(database);
    await refused.beginTransaction();
    await misses.add(ana);
    await refused.rollbackTransaction();
    expect(await misses.count(ana)).toBe(1);
  });

  it('loses no miss counted at once by two instances, and keeps them across a restart', async () => {
    const other = await PostgresDatabase.open(url);
    try {
      const otherMisses = new PostgresPromotionCodeMisses(other);
      await other.attach();
      await Promise.all(Array.from({ length: 10 }, (_, n) => (n % 2 ? misses : otherMisses).add(ana)));
    } finally {
      await other.close();
    }
    const restarted = await PostgresDatabase.open(url);
    try {
      const again = new PostgresPromotionCodeMisses(restarted);
      await restarted.migrate();
      expect(await again.count(ana)).toBe(10);
    } finally {
      await restarted.close();
    }
  });
});
