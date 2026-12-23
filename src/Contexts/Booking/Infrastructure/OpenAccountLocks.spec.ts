import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { Clock } from '@SharedKernel/Application/Clock';

import { AccountsOpenAccounts } from './AccountsOpenAccounts';
import { PostgresBookingQueries } from './PostgresBookingQueries';
import { PostgresBookings } from './PostgresBookings';

const NOW = new Date('2026-12-23T10:00:00.000Z');

/**
 * A stay booked while its traveller's or its host's account closes (ADR 224, I12): with locks on resources (ADR 217), the booking
 * waits for the closing that asked first whether a stay is to come, and the closing waits for a booking that read the account open.
 */
describe('The lock of an open account (ADR 224)', () => {
  let database: PostgresDatabase;
  let open: AccountsOpenAccounts;
  let stays: PostgresBookingQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    // The view of an account is there while it is open: these tests ask only whether one waits for the other.
    open = new AccountsOpenAccounts(database, { findView: async () => ({ id: 'any' }) } as unknown as IAccountQueries);
    new PostgresBookings(database); // declares the bookings the closing reads
    stays = new PostgresBookingQueries(database, (() => NOW) as Clock);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('I12: a booking that reads its traveller open waits for the closing that asked whether a stay is to come', async () => {
    const { waited } = await oneAfterTheOther(
      database,
      () => stays.hasStayToCome('traveller_1', NOW),
      () => open.areOpen(['traveller_1', 'host_1']),
    );
    expect(waited).toBe(true);
  });

  it('I12: a closing that asks whether a stay is to come waits for a booking that read its host open', async () => {
    const { waited } = await oneAfterTheOther(
      database,
      () => open.areOpen(['traveller_1', 'host_1']),
      () => stays.hasStayToCome('host_1', NOW),
    );
    expect(waited).toBe(true);
  });

  it('leaves the bookings and closings of other accounts side by side', async () => {
    const { waited } = await oneAfterTheOther(
      database,
      () => open.areOpen(['traveller_1', 'host_1']),
      () => stays.hasStayToCome('traveller_2', NOW),
    );
    expect(waited).toBe(false);
  });
});
