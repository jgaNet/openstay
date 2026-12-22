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
      const transaction1 = await database.transaction();
      await transaction1.within(async () => {
        expect(await numbers.take()).toBe(1);
      });
      await transaction1.rollback();
      const transaction2 = await database.transaction();
      await transaction2.within(async () => {
        expect(await numbers.take()).toBe(1);
      });
      await transaction2.commit();
      const transaction3 = await database.transaction();
      await transaction3.within(async () => {
        expect(await numbers.take()).toBe(2);
      });
      await transaction3.commit();
    });
  });
});
