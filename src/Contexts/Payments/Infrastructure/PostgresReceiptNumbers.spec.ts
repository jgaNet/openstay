import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PostgresReceiptNumbers } from './PostgresReceiptNumbers';

describe('PostgresReceiptNumbers', () => {
  let database: PostgresDatabase;
  let numbers: PostgresReceiptNumbers;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    numbers = new PostgresReceiptNumbers(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('gives 1, then 2, to the transactions that commit, and gives a rolled-back number back: no gap (the storm\'s "No gap?")', async () => {
    await database.exclusive(async () => {
      await database.begin();
      expect(await numbers.take()).toBe(1);
      await database.rollback();

      await database.begin();
      expect(await numbers.take()).toBe(1);
      await database.commit();

      await database.begin();
      expect(await numbers.take()).toBe(2);
      await database.commit();
    });
  });
});
