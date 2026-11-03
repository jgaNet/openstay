import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { freshDatabaseUrl } from '@Architecture/Infrastructure/PostgreSQL/freshDatabaseUrl';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { PostgresPayouts } from '@Contexts/Payments/Infrastructure/PostgresPayouts';

const request = (bookingId: string, providerPayoutId: string) =>
  Payout.request({
    reference: bookingId,
    hostId: 'ines',
    accountId: 'acct_1',
    lines: [{ bookingId, amount: 1_000 }],
    providerPayoutId,
    providerStatus: 'pending',
  }).data as Payout;

describe('PostgresPayouts', () => {
  it('keeps a failed payout as history and holds one live payout per booking (ADR 38)', async () => {
    const database = new PostgresDatabase(await freshDatabaseUrl());
    const payouts = new PostgresPayouts(database);

    await payouts.save(request('booking-1', 'po_1'));
    const first = (await payouts.loadLiveForBooking('booking-1'))!;
    first.failed({ providerPayoutId: 'po_1' });
    expect((await payouts.save(first)).isSuccess()).toBe(true);
    expect(await payouts.loadLiveForBooking('booking-1')).toBeNull();
    expect(await payouts.attemptsForBooking('booking-1')).toBe(1);

    const second = request('booking-1', 'po_2');
    expect((await payouts.save(second)).isSuccess()).toBe(true);
    expect((await payouts.loadLiveForBooking('booking-1'))?.status).toBe('pending');

    // A third while the second is live is a lost race, not a second live payout.
    expect((await payouts.save(request('booking-1', 'po_3'))).isFailure()).toBe(true);
    expect(await payouts.attemptsForBooking('booking-1')).toBe(2);
    await database.pool.end();
  });
});
