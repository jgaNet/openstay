import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { PostgresSuspendedHosts } from './PostgresSuspendedHosts';

/**
 * A stay booked or held while its host is being suspended (ADR 214, I12): with locks on resources (ADR 217), the stay waits for the
 * suspension and then reads it, or is made first and the suspension, which waits for it, finds it and cancels it.
 */
describe('The lock of a host’s suspension (ADR 217)', () => {
  let database: PostgresDatabase;
  let suspended: PostgresSuspendedHosts;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    suspended = new PostgresSuspendedHosts(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('I12: a booking that asks whether its host is suspended waits for the suspension, and reads it', async () => {
    const { waited, answer } = await oneAfterTheOther(
      database,
      () => suspended.suspend('host_1'),
      () => suspended.isSuspended('host_1'),
    );

    expect(waited).toBe(true);
    expect(answer).toBe(true);
  });

  it('I12: a suspension waits for a booking that read its host was not suspended', async () => {
    expect(
      (
        await oneAfterTheOther(
          database,
          () => suspended.isSuspended('host_1'),
          () => suspended.suspend('host_1'),
        )
      ).waited,
    ).toBe(true);
  });

  it('leaves two hosts to two transactions side by side', async () => {
    expect(
      (
        await oneAfterTheOther(
          database,
          () => suspended.suspend('host_1'),
          () => suspended.isSuspended('host_2'),
        )
      ).waited,
    ).toBe(false);
  });
});
