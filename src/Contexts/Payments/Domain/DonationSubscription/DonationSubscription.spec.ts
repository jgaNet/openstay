import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';
import {
  DonationSubscriptionAmountChangedEvent,
  DonationSubscriptionCancelledEvent,
  DonationSubscriptionChargedEvent,
  DonationSubscriptionLapsedEvent,
  DonationSubscriptionStartedEvent,
} from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionEvents';

function started() {
  const made = DonationSubscription.request({ monthlyDonationId: 'monthly-1', amount: 1000 });
  if (made.isFailure()) throw made.error;
  made.data.openAtProvider({ id: 'cs_1', payUrl: 'https://pay.example/cs_1' });
  made.data.pullDomainEvents();
  return made.data;
}

const charge = (chargeId: string, subscriptionId: string | null = 'sub_1') => ({
  chargeId,
  subscriptionId,
  amount: 1000,
  fee: 40,
});

describe('DonationSubscription', () => {
  it('refuses an amount that is not a whole number of cents above zero', () => {
    expect(DonationSubscription.request({ monthlyDonationId: 'm', amount: 0 }).isFailure()).toBe(true);
    expect(DonationSubscription.request({ monthlyDonationId: 'm', amount: 9.5 }).isFailure()).toBe(true);
  });

  it('is asked of the provider once, under the pledge key and reference, and starts once', () => {
    const made = DonationSubscription.request({ monthlyDonationId: 'monthly-1', amount: 1000 });
    if (made.isFailure()) throw made.error;
    const subscription = made.data;
    expect(subscription.providerIdempotencyKey).toBe('donation-subscription:monthly-1');
    expect(subscription.reference).toBe('monthly-donation:monthly-1');
    expect(subscription.providerTarget).toBeNull();

    subscription.openAtProvider({ id: 'cs_1', payUrl: 'https://pay.example/cs_1' });
    subscription.openAtProvider({ id: 'cs_2', payUrl: 'https://pay.example/cs_2' });
    expect(subscription.status).toBe('started');
    expect(subscription.toSnapshot().payUrl).toBe('https://pay.example/cs_1');
    const events = subscription.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationSubscriptionStartedEvent);

    expect(subscription.openAtProvider({ id: '', payUrl: 'x' }).isFailure()).toBe(true);
  });

  it('counts each charge once, becomes active, and keeps the subscription the provider names', () => {
    const subscription = started();
    expect(subscription.providerTarget).toBe('cs_1');

    const first = subscription.providerCharged(charge('in_1'));
    expect(first.isSuccess() && first.data).toBe(true);
    expect(subscription.status).toBe('active');
    expect(subscription.providerTarget).toBe('sub_1');
    const events = subscription.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationSubscriptionChargedEvent);
    expect(events[0].payload).toEqual({
      donationSubscriptionId: subscription.toSnapshot().id,
      monthlyDonationId: 'monthly-1',
      chargeId: 'in_1',
      amount: 1000,
      fee: 40,
    });

    const again = subscription.providerCharged(charge('in_1'));
    expect(again.isSuccess() && again.data).toBe(false);
    expect(subscription.pullDomainEvents()).toHaveLength(0);
  });

  it('refuses a charge it cannot read', () => {
    const subscription = started();
    expect(subscription.providerCharged({ ...charge('in_1'), fee: Number.NaN }).isFailure()).toBe(true);
    expect(subscription.providerCharged({ ...charge(''), amount: 1000 }).isFailure()).toBe(true);
  });

  it('keeps a new amount once, and nothing once ended', () => {
    const subscription = started();
    subscription.providerCharged(charge('in_1'));
    subscription.pullDomainEvents();

    subscription.amountChanged(2500);
    subscription.amountChanged(2500);
    expect(subscription.amount).toBe(2500);
    const events = subscription.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationSubscriptionAmountChangedEvent);

    subscription.endAtDonorsWord();
    subscription.amountChanged(3000);
    expect(subscription.amount).toBe(2500);
  });

  it('ended at its donor’s word does not lapse when the provider then ends it', () => {
    const subscription = started();
    subscription.endAtDonorsWord();
    expect(subscription.status).toBe('cancelled');
    expect(subscription.pullDomainEvents()[0]).toBeInstanceOf(DonationSubscriptionCancelledEvent);

    subscription.providerEnded('cancellation_requested');
    expect(subscription.status).toBe('cancelled');
    expect(subscription.pullDomainEvents()).toHaveLength(0);
  });

  it('lapses once when the provider gives up, and a charge after it still counts', () => {
    const subscription = started();
    subscription.providerCharged(charge('in_1'));
    subscription.pullDomainEvents();

    subscription.providerEnded('payment_failed');
    subscription.providerEnded('payment_failed');
    expect(subscription.status).toBe('lapsed');
    const events = subscription.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(DonationSubscriptionLapsedEvent);
    expect(events[0].payload).toMatchObject({ reason: 'payment_failed' });

    const late = subscription.providerCharged(charge('in_2'));
    expect(late.isSuccess() && late.data).toBe(true);
    expect(subscription.status).toBe('lapsed');
  });
});
