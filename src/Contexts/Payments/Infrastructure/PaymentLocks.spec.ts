import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { inTransaction, oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

import { PostgresPayments } from './PostgresPayments';
import { PostgresPayoutPause } from './PostgresPayoutPause';
import { PostgresPayouts } from './PostgresPayouts';

/**
 * The money rules the global write lock alone held (ADR 214, I2 to I5), held with locks on resources (ADR 217): two transactions that
 * decide about the same payment, the same host's payouts of a day, or the pause, run one after the other, the second on what the
 * first wrote.
 */
describe('The locks of the payments and the payouts (ADR 217)', () => {
  let database: PostgresDatabase;
  let payments: PostgresPayments;
  let payouts: PostgresPayouts;
  let pauses: PostgresPayoutPause;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    payments = new PostgresPayments(database);
    payouts = new PostgresPayouts(database);
    pauses = new PostgresPayoutPause(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  async function due(bookingId: string): Promise<void> {
    const payment = Payment.due({
      bookingId,
      travellerId: 'traveller_1',
      listingId: 'listing_1',
      hostId: 'host_1',
      amount: 20000,
      dueBy: '2027-01-01T00:00:00.000Z',
    }).data!;
    await inTransaction(database, () => payments.save(payment));
  }

  /** Reads a payment and saves it again, as a refund or a provider's answer does: its version goes one up. */
  const decideAbout = (bookingId: string) => async () => {
    const payment = (await payments.findByBooking(bookingId))!;
    await payments.save(payment);
  };

  it('I2, I3: a refund and the payout sweep read a payment one after the other, the second at what the first stored', async () => {
    await due('booking_1');

    const { waited, answer } = await oneAfterTheOther(database, decideAbout('booking_1'), () =>
      payments.findByBooking('booking_1'),
    );

    expect(waited).toBe(true);
    expect(answer!.version).toBe(2);
  });

  it('reads a payment the provider names under the same lock as its booking', async () => {
    await due('booking_2');
    await database.run("UPDATE payments SET provider_payment_id = 'pay_2' WHERE booking_id = 'booking_2'");

    const { waited, answer } = await oneAfterTheOther(database, decideAbout('booking_2'), () =>
      payments.findByProviderPaymentId('pay_2'),
    );

    expect(waited).toBe(true);
    expect(answer!.version).toBe(2);
  });

  it('leaves two payments of two bookings to two transactions side by side', async () => {
    await due('booking_3');
    await due('booking_4');

    const { waited } = await oneAfterTheOther(database, decideAbout('booking_3'), () =>
      payments.findByBooking('booking_4'),
    );

    expect(waited).toBe(false);
  });

  it('I4: two sweeps decide a host’s payouts of a day one after the other, the second seeing the payout the first opened', async () => {
    const open = async () => {
      expect(await payouts.findByHostOn('host_1', '2027-01-04')).toEqual([]);
      const payout = Payout.owe({
        hostId: 'host_1',
        providerAccountId: 'acct_1',
        owedOn: '2027-01-04',
        bookings: [{ bookingId: 'booking_5', amount: 19000 }],
        attempt: 1,
      }).data!;
      await payouts.save(payout);
    };

    const { waited, answer } = await oneAfterTheOther(database, open, () =>
      payouts.findByHostOn('host_1', '2027-01-04'),
    );

    expect(waited).toBe(true);
    expect(answer).toHaveLength(1);
  });

  const pause = async () => {
    const paused = (await pauses.current()).pause({
      reason: 'an audit',
      adminId: 'admin_1',
      at: '2027-01-04T08:00:00Z',
    });
    await pauses.save(paused.data!);
  };

  it('I5: a pause waits for the sweep that read the pause to end', async () => {
    expect((await oneAfterTheOther(database, () => pauses.current(), pause)).waited).toBe(true);
  });

  it('I5: a sweep that starts while a pause is being answered waits for it, and sees it', async () => {
    const { waited, answer } = await oneAfterTheOther(database, pause, () => pauses.current());

    expect(waited).toBe(true);
    expect(answer.paused).toBe(true);
  });
});
