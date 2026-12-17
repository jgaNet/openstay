import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresSignInFailures } from './PostgresSignInFailures';

describe('The failed sign-ins, in the database (ADR 159)', () => {
  let url: string;
  let database: PostgresDatabase;
  let failures: PostgresSignInFailures;
  const at = (minutes: number) => new Date(Date.parse('2026-12-16T10:00:00Z') + minutes * 60_000);

  beforeEach(async () => {
    url = await createEphemeralUrl();
    database = await PostgresDatabase.open(url);
    failures = new PostgresSignInFailures(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('counts the failures of an email within the window, and forgets the older ones and a success', async () => {
    await failures.add('ana@example.com', at(0), at(-15), 17);
    await failures.add('ana@example.com', at(10), at(-5), 17);
    await failures.add('ben@example.com', at(10), at(-5), 17);
    expect(await failures.of('ana@example.com', at(-5), at(10))).toEqual([at(0), at(10)]);
    expect(await failures.of('ana@example.com', at(1), at(16))).toEqual([at(10)]);

    await failures.add('ana@example.com', at(20), at(5), 17);
    expect(await failures.of('ana@example.com', at(-60), at(20))).toEqual([at(10), at(20)]);

    await failures.forget('ana@example.com');
    expect(await failures.of('ana@example.com', at(-60), at(20))).toEqual([]);
    expect(await failures.of('ben@example.com', at(-60), at(20))).toEqual([at(10)]);
  });

  it('keeps the last failures only, and forgets an email whose last failure is no longer counted', async () => {
    for (let minute = 0; minute < 5; minute++) await failures.add('ana@example.com', at(minute), at(-15), 3);
    expect(await failures.of('ana@example.com', at(-15), at(5))).toEqual([at(2), at(3), at(4)]);

    await failures.add('ben@example.com', at(30), at(15), 3);
    expect(await database.get('SELECT email FROM sign_in_failures WHERE email = ?', 'ana@example.com')).toBeUndefined();
  });

  it('keeps a failure counted while a transaction is open, when that transaction rolls back', async () => {
    const refused = new PostgresUnitOfWork(database);
    await refused.beginTransaction();
    await failures.add('ana@example.com', at(0), at(-15), 17);
    await refused.rollbackTransaction();
    expect(await failures.of('ana@example.com', at(-15), at(0))).toEqual([at(0)]);
  });

  it('answers every instance the same failures, across a restart: they are the database’s', async () => {
    await failures.add('ana@example.com', at(0), at(-15), 17);
    const other = await PostgresDatabase.open(url);
    try {
      const elsewhere = new PostgresSignInFailures(other);
      await other.migrate();
      await elsewhere.add('ana@example.com', at(1), at(-14), 17);
    } finally {
      await other.close();
    }
    expect(await failures.of('ana@example.com', at(-14), at(1))).toEqual([at(0), at(1)]);
  });
});
