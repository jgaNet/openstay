import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';
import {
  PayoutFailedEvent,
  PayoutPaidEvent,
  PayoutRequestedEvent,
} from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';

const requested = (overrides: Partial<Parameters<typeof Payout.request>[0]> = {}) =>
  Payout.request({
    reference: 'booking-1',
    hostId: 'ines',
    accountId: 'acct_1',
    lines: [{ bookingId: 'booking-1', amount: 47_700 }],
    providerPayoutId: 'po_1',
    providerStatus: 'pending',
    at: '2026-12-02T00:00:00.000Z',
    ...overrides,
  });

describe('Payout', () => {
  it('is pending once the provider accepted it, and records that it was requested', () => {
    const result = requested();
    expect(result.isSuccess()).toBe(true);
    const payout = result.data as Payout;

    expect(payout).toMatchObject({
      reference: 'booking-1',
      hostId: 'ines',
      amount: 47_700,
      bookingIds: ['booking-1'],
      status: 'pending',
    });
    expect(payout.pullDomainEvents().filter(event => event instanceof PayoutRequestedEvent)).toHaveLength(1);
  });

  it('refuses an amount that is not a whole number of cents of at least one, a payout without ids, and a word that is not pending', () => {
    expect(requested({ lines: [{ bookingId: 'booking-1', amount: 0 }] }).isFailure()).toBe(true);
    expect(requested({ lines: [{ bookingId: 'booking-1', amount: 10.5 }] }).isFailure()).toBe(true);
    expect(requested({ lines: [{ bookingId: ' ', amount: 1_000 }] }).isFailure()).toBe(true);
    expect(requested({ lines: [] }).isFailure()).toBe(true);
    expect(requested({ providerPayoutId: '' }).isFailure()).toBe(true);
    expect(requested({ providerStatus: 'paid' }).isFailure()).toBe(true);
  });

  it('is paid once the provider says so, and says so once', () => {
    const payout = requested().data as Payout;

    expect(payout.paid({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('paid');
    expect(payout.paid({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.pullDomainEvents().filter(event => event instanceof PayoutPaidEvent)).toHaveLength(1);
  });

  it('is no change for a word about a payout OpenStay did not make', () => {
    const payout = requested().data as Payout;

    expect(payout.paid({ providerPayoutId: 'po_other' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('pending');
    expect(payout.pullDomainEvents().filter(event => event instanceof PayoutPaidEvent)).toHaveLength(0);
  });

  it('is rebuilt from storage with what it was, recording nothing', () => {
    const payout = requested().data as Payout;
    payout.paid({ providerPayoutId: 'po_1' });
    const rebuilt = Payout.fromSnapshot({ ...payout.toSnapshot(), version: 1 });

    expect(rebuilt.status).toBe('paid');
    expect(rebuilt.toSnapshot().id).toBe(payout.toSnapshot().id);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
  });

  it('is failed once the provider says so, records that, and is never paid after it (ADR 38)', () => {
    const payout = requested().data as Payout;

    expect(payout.failed({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('failed');
    expect(payout.failed({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.paid({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('failed');

    const events = payout.pullDomainEvents();
    expect(events.filter(event => event instanceof PayoutFailedEvent)).toHaveLength(1);
    expect(events.filter(event => event instanceof PayoutPaidEvent)).toHaveLength(0);
  });

  it('is no change for a failure word about a payout OpenStay did not make, or about one already paid', () => {
    const payout = requested().data as Payout;
    expect(payout.failed({ providerPayoutId: 'po_other' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('pending');

    payout.paid({ providerPayoutId: 'po_1' });
    expect(payout.failed({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    expect(payout.status).toBe('paid');
  });

  it('pays several bookings at once: its amount is the sum of their shares, and it names each booking (feature 47)', () => {
    const payout = requested({
      reference: 'a-reference-of-openstay',
      lines: [
        { bookingId: 'booking-2', amount: 20_000 },
        { bookingId: 'booking-1', amount: 27_700 },
      ],
    }).data as Payout;

    expect(payout).toMatchObject({ reference: 'a-reference-of-openstay', amount: 47_700 });
    expect(payout.bookingIds).toEqual(['booking-2', 'booking-1']);
    expect(payout.lines).toEqual([
      { bookingId: 'booking-2', amount: 20_000 },
      { bookingId: 'booking-1', amount: 27_700 },
    ]);
    expect(payout.paid({ providerPayoutId: 'po_1' }).isSuccess()).toBe(true);
    const paid = payout.pullDomainEvents().find(event => event instanceof PayoutPaidEvent);
    expect(paid?.payload).toMatchObject({ bookingIds: ['booking-2', 'booking-1'], amount: 47_700 });
  });

  it('refuses a payout that names a booking twice', () => {
    expect(
      requested({
        lines: [
          { bookingId: 'booking-1', amount: 1_000 },
          { bookingId: 'booking-1', amount: 1_000 },
        ],
      }).isFailure(),
    ).toBe(true);
  });
});
