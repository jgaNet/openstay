import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { inTransaction, oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { AccountWatch } from '@Contexts/Moderation/Domain/AccountWatch/AccountWatch';

import { PostgresAccountWatches } from './PostgresAccountWatches';

/**
 * An account's watch under the locks on resources (ADR 217): the first messages a traveller sends at once to many hosts reach the
 * watch from as many reactions, each in its own transaction, each with three attempts at a conflict. Read one after the other, none
 * of them is lost, and the sixth host flags the account once.
 */
const at = new Date('2026-12-23T10:00:00.000Z');
const ATTEMPTS = 3;

describe('The lock of an account watch (ADR 217)', () => {
  let database: PostgresDatabase;
  let watches: PostgresAccountWatches;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    watches = new PostgresAccountWatches(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  /** What the reaction to a started conversation does, in a transaction of its own. */
  const note = (n: number) =>
    inTransaction(database, async () => {
      for (let attempt = 1; ; attempt++) {
        const watch = (await watches.findByAccount('tr_1')) ?? AccountWatch.watch('tr_1');
        watch.noteConversation({ conversationId: `cv_${n}`, hostId: `host_${n}`, text: 'Free?', at });
        const saved = await watches.save(watch);
        if (saved.isSuccess()) return;
        if (attempt === ATTEMPTS) throw saved.error;
      }
    });

  it('notes every first message sent at once to eight hosts, and flags the account once', async () => {
    await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(note));

    const watch = (await watches.findByAccount('tr_1'))!.toSnapshot();
    expect(watch.firstMessages.map(each => each.conversationId).sort()).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map(n => `cv_${n}`).sort(),
    );
    expect(watch.flags.map(each => each.kind)).toEqual(['same-message']);
  });

  it('reads an account’s watch one transaction after the other, and two accounts’ side by side', async () => {
    await note(1);

    expect(
      (
        await oneAfterTheOther(
          database,
          () => watches.findByAccount('tr_1'),
          () => watches.findByAccount('tr_1'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => watches.findByAccount('tr_1'),
          () => watches.findByAccount('tr_2'),
        )
      ).waited,
    ).toBe(false);
  });
});
