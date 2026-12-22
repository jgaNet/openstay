import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresTellingFailures } from './PostgresTellingFailures';

const failure = (bookingId: string, reason = 'down', subject: 'reservation' | 'change' = 'reservation') => ({
  bookingId,
  subject,
  reason,
  at: '2026-12-18T10:00:00.000Z',
});

describe('PostgresTellingFailures', () => {
  let url: string;
  let one: PostgresDatabase;
  let two: PostgresDatabase;
  beforeEach(async () => {
    url = await createEphemeralUrl();
    one = await PostgresDatabase.open(url);
    two = await PostgresDatabase.open(url);
  });
  afterEach(async () => {
    await one.close();
    await two.close();
  });

  const failuresOn = async (database: PostgresDatabase) => {
    const failures = new PostgresTellingFailures(database);
    await database.migrate();
    return failures;
  };

  it('keeps the last failure of each booking and subject, the newest first, until it is told', async () => {
    const failures = await failuresOn(one);
    await failures.failed('c-1', failure('b-1'));
    await failures.failed('c-1', failure('b-2'));
    await failures.failed('c-1', failure('b-1', 'still down'));
    await failures.failed('c-1', failure('b-1', 'refused', 'change'));
    await failures.failed('c-2', failure('b-3'));

    expect(await failures.of('c-1')).toEqual([
      failure('b-1', 'refused', 'change'),
      failure('b-1', 'still down'),
      failure('b-2'),
    ]);

    await failures.succeeded('c-1', 'b-1', 'reservation');
    expect((await failures.of('c-1')).map(each => each.bookingId)).toEqual(['b-1', 'b-2']);
    expect(await failures.of('c-2')).toEqual([failure('b-3')]);
  });

  it('notes a failure whatever the transaction around it does, and another process reads it', async () => {
    const failures = await failuresOn(one);
    const transaction = await one.transaction();
    await transaction.within(() => failures.failed('c-1', failure('b-1')));
    await transaction.rollback();

    expect(await (await failuresOn(two)).of('c-1')).toEqual([failure('b-1')]);
  });

  it('counts the failures of a booking and subject, keeps the first, and forgets them once told', async () => {
    const failures = await failuresOn(one);
    expect(await failures.attemptsOf('c-1', 'b-1', 'reservation')).toBeNull();
    await failures.failed('c-1', failure('b-1'));
    await failures.failed('c-1', { ...failure('b-1'), at: '2026-12-18T10:01:00.000Z' });
    await failures.failed('c-1', failure('b-1', 'down', 'change'));

    expect(await failures.attemptsOf('c-1', 'b-1', 'reservation')).toEqual({
      attempts: 2,
      firstFailedAt: '2026-12-18T10:00:00.000Z',
      lastFailedAt: '2026-12-18T10:01:00.000Z',
    });
    await failures.succeeded('c-1', 'b-1', 'reservation');
    expect(await failures.attemptsOf('c-1', 'b-1', 'reservation')).toBeNull();
    expect((await failures.attemptsOf('c-1', 'b-1', 'change'))?.attempts).toBe(1);
  });
});
