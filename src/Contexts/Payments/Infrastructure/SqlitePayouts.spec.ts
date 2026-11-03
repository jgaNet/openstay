import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import { SqlitePayouts } from '@Contexts/Payments/Infrastructure/SqlitePayouts';

const request = (bookingId: string, providerPayoutId: string) =>
  Payout.request({
    bookingId,
    hostId: 'ines',
    accountId: 'acct_1',
    amount: 1_000,
    providerPayoutId,
    providerStatus: 'pending',
  }).data as Payout;

describe('SqlitePayouts', () => {
  it('keeps a failed payout as history and holds one live payout per booking (ADR 38)', async () => {
    const database = new SqliteDatabase(':memory:');
    const payouts = new SqlitePayouts(database);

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
  });

  it('migrates the ADR 37 table, keeping its payouts', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'openstay-payouts-migrate-')), 'openstay.sqlite');
    const legacy = new SqliteDatabase(path);
    legacy.connection.exec(`
      CREATE TABLE payouts (
        id TEXT PRIMARY KEY, booking_id TEXT NOT NULL UNIQUE, host_id TEXT NOT NULL, account_id TEXT NOT NULL,
        amount INTEGER NOT NULL, status TEXT NOT NULL, provider_payout_id TEXT NOT NULL UNIQUE, at TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      INSERT INTO payouts VALUES ('p1', 'booking-1', 'ines', 'acct_1', 1000, 'paid', 'po_1', '2026-12-02T00:00:00.000Z', 2);
    `);
    legacy.connection.close?.();

    const payouts = new SqlitePayouts(new SqliteDatabase(path));
    const [listed] = await payouts.listForHost('ines');
    expect(listed).toMatchObject({ bookingIds: ['booking-1'], amount: 1000, status: 'paid' });
    expect((await payouts.loadLiveForBooking('booking-1'))?.status).toBe('paid');
    expect((await payouts.save(request('booking-1', 'po_2'))).isFailure()).toBe(true);
  });
});
