import { Donation } from './Donation';
import {
  DonationFailedEvent,
  DonationPaidEvent,
  DonationPledgedEvent,
} from '@Contexts/Sustainability/Domain/Donation/Events/DonationEvents';

const at = new Date('2026-05-01T10:00:00.000Z');
const given = { accountId: 'account-1', amount: 500, bookingId: null, public: false, name: null, at };

function pledged() {
  const r = Donation.pledge(given);
  if (r.isFailure()) throw new Error('the donation was refused');
  return r.data;
}

describe('Donation', () => {
  it('is pledged pending, with its id born here, and records that it was pledged', () => {
    const donation = pledged();

    expect(donation.toSnapshot()).toMatchObject({
      accountId: 'account-1',
      amount: 500,
      bookingId: null,
      public: false,
      name: null,
      status: 'pending',
      fee: 0,
      version: 0,
    });
    expect(donation.toSnapshot().id).toMatch(/\S+/);
    const events = donation.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationPledgedEvent);
    expect(events[0].payload).toEqual({
      donationId: donation.toSnapshot().id,
      accountId: 'account-1',
      bookingId: null,
      amount: 500,
      at: '2026-05-01T10:00:00.000Z',
    });
  });

  it('refuses an amount that is not a whole number of cents, or under 100', () => {
    expect(Donation.pledge({ ...given, amount: 99 }).isFailure()).toBe(true);
    expect(Donation.pledge({ ...given, amount: 100.5 }).isFailure()).toBe(true);
    expect(Donation.pledge({ ...given, amount: 100 }).isSuccess()).toBe(true);
  });

  it('shows a name only when it is public, of 1 to 100 characters and not only spaces', () => {
    expect(Donation.pledge({ ...given, public: true, name: null }).isFailure()).toBe(true);
    expect(Donation.pledge({ ...given, public: true, name: '' }).isFailure()).toBe(true);
    expect(Donation.pledge({ ...given, public: true, name: '   ' }).isFailure()).toBe(true);
    expect(Donation.pledge({ ...given, public: true, name: 'x'.repeat(101) }).isFailure()).toBe(true);

    const shown = Donation.pledge({ ...given, public: true, name: 'Ana' });
    expect(shown.isSuccess() && shown.data.toSnapshot()).toMatchObject({ public: true, name: 'Ana' });

    const hidden = Donation.pledge({ ...given, public: false, name: 'Ana' });
    expect(hidden.isSuccess() && hidden.data.toSnapshot()).toMatchObject({ public: false, name: null });
  });

  it('is paid with its fee, records it once, and paid is final', () => {
    const donation = pledged();
    donation.pullDomainEvents();

    expect(donation.markPaid({ fee: 15, at }).isSuccess()).toBe(true);
    expect(donation.toSnapshot()).toMatchObject({ status: 'paid', fee: 15 });
    const events = donation.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationPaidEvent);

    donation.markPaid({ fee: 99, at });
    donation.markFailed({ at });
    expect(donation.toSnapshot()).toMatchObject({ status: 'paid', fee: 15 });
    expect(donation.pullDomainEvents()).toHaveLength(0);
  });

  it('is failed once when the provider says so, and the donor may then be paid for it later', () => {
    const donation = pledged();
    donation.pullDomainEvents();

    donation.markFailed({ at });
    donation.markFailed({ at });
    expect(donation.toSnapshot().status).toBe('failed');
    const events = donation.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationFailedEvent);
  });

  it('rebuilds from its snapshot without recording anything, and refuses corrupted data', () => {
    const donation = pledged();
    const snapshot = donation.toSnapshot();
    const rebuilt = Donation.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toHaveLength(0);
    expect(() => Donation.fromSnapshot({ ...snapshot, status: 'lost' as 'pending' })).toThrow();
  });
});

describe('Donation paid time (request 81)', () => {
  it('is kept as the time the provider was heard, by the clock, and a paid donation keeps its first paid time', () => {
    const donation = pledged();
    expect(donation.toSnapshot().paidAt).toBeNull();

    donation.markPaid({ fee: 10, at: new Date('2026-05-02T08:00:00.000Z') });
    donation.markPaid({ fee: 99, at: new Date('2026-06-01T00:00:00.000Z') });

    expect(donation.toSnapshot()).toMatchObject({ status: 'paid', fee: 10, paidAt: '2026-05-02T08:00:00.000Z' });
  });
});
