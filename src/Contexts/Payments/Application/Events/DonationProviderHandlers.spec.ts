import { EventEmitter } from 'events';

import { ExecutionContext, UnitOfWork } from '@Architecture/Application';
import { ConcurrencyConflictException, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import {
  DonationPledgedIntegrationEvent,
  MonthlyDonationAmountChangedIntegrationEvent,
  MonthlyDonationPledgedIntegrationEvent,
  MonthlyDonationStoppedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/DonationIntegrationEvents';

import { DonationPayment, DonationPaymentSnapshot } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';
import {
  DonationSubscription,
  DonationSubscriptionSnapshot,
} from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';

import { DonationPledgedIntegrationEventHandler } from './DonationPledgedIntegrationEventHandler';
import { MonthlyDonationAmountChangedIntegrationEventHandler } from './MonthlyDonationAmountChangedIntegrationEventHandler';
import { MonthlyDonationPledgedIntegrationEventHandler } from './MonthlyDonationPledgedIntegrationEventHandler';
import { MonthlyDonationStoppedIntegrationEventHandler } from './MonthlyDonationStoppedIntegrationEventHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const AT = NOW.toISOString();

/** One aggregate as storage keeps it: every read is a fresh aggregate, as a transaction reads it. */
class Store<A extends { toSnapshot(): S }, S> {
  stored: S | null = null;
  /** How many saves refuse with a conflict before one is stored, as a transaction that lost a race does. */
  conflicts = 0;
  constructor(private readonly rebuild: (snapshot: S) => A) {}
  async find(): Promise<A | null> {
    return this.stored === null ? null : this.rebuild(this.stored);
  }
  async save(aggregate: A) {
    if (this.conflicts > 0) {
      this.conflicts -= 1;
      throw new ConcurrencyConflictException('Payments', 'it changed');
    }
    this.stored = aggregate.toSnapshot();
    return Result.ok();
  }
}

/** A provider that says what it was asked and whether a transaction was open then, and accepts everything. */
class Provider {
  asked: { what: string; inTransaction: boolean }[] = [];
  /** What happens elsewhere while the provider answers. */
  meanwhile: () => void = () => undefined;
  constructor(private readonly inTransaction: () => boolean) {}
  #asked(what: string): void {
    this.asked.push({ what, inTransaction: this.inTransaction() });
    const meanwhile = this.meanwhile;
    this.meanwhile = () => undefined;
    meanwhile();
  }
  async createPayment({ idempotencyKey }: { idempotencyKey: string }) {
    this.#asked(`createPayment ${idempotencyKey}`);
    return Result.ok({
      id: 'pi_1',
      amount: 500,
      reference: 'donation:d-1',
      status: 'requires_payment',
      payUrl: 'https://p/1',
    });
  }
  async createSubscription({ idempotencyKey }: { idempotencyKey: string }) {
    this.#asked(`createSubscription ${idempotencyKey}`);
    return Result.ok({ id: 'cs_1', payUrl: 'https://p/s1' });
  }
  async changeSubscriptionAmount({ subscription, amount }: { subscription: string; amount: number }) {
    this.#asked(`changeSubscriptionAmount ${subscription} ${amount}`);
    return Result.ok(undefined);
  }
  async endSubscription({ subscription }: { subscription: string }) {
    this.#asked(`endSubscription ${subscription}`);
    return Result.ok(undefined);
  }
}

function harness() {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  // A reaction runs in a unit of work of its own (`forReaction()`): each one made is watched for an open transaction.
  const made: UnitOfWork[] = [];
  const another = unitOfWork.another.bind(unitOfWork);
  unitOfWork.another = () => {
    const reactions = another();
    made.push(reactions);
    return reactions;
  };
  const provider = new Provider(() => made.some(each => each.hasActiveTransaction()));
  const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
  const context = new ExecutionContext({ traceId: 'trace', auth: {}, eventBus: bus, unitOfWork });
  return { provider, bus, context };
}

function donations() {
  const { provider, bus, context } = harness();
  const store = new Store<DonationPayment, DonationPaymentSnapshot>(DonationPayment.fromSnapshot);
  const handler = new DonationPledgedIntegrationEventHandler(
    { findByDonation: () => store.find(), save: (p: DonationPayment) => store.save(p) } as never,
    provider as never,
  );
  const event = DonationPledgedIntegrationEvent.set({
    donationId: 'd-1',
    accountId: 'a-1',
    bookingId: null,
    amount: 500,
    at: AT,
  } as never);
  return { store, provider, run: () => handler.handle(bus.publish(event, context)) };
}

/** A subscription the provider opened a page for: it knows it by that page until a month names its subscription. */
function started(): DonationSubscriptionSnapshot {
  const subscription = DonationSubscription.request({ monthlyDonationId: 'm-1', amount: 500 })
    .data as DonationSubscription;
  subscription.openAtProvider({ id: 'cs_1', payUrl: 'https://p/s1' });
  return subscription.toSnapshot();
}

/** The same subscription once its first month was taken, under the provider's subscription `sub_1`. */
function charged(): DonationSubscriptionSnapshot {
  const subscription = DonationSubscription.fromSnapshot(started());
  subscription.providerCharged({ chargeId: 'ch_1', subscriptionId: 'sub_1', amount: 500, fee: 30 });
  return subscription.toSnapshot();
}

function subscriptions(
  make: (
    repository: never,
    provider: never,
  ) => { handle: (operation: never) => Promise<{ status: string; result?: { error?: unknown } }> },
  event: unknown,
) {
  const { provider, bus, context } = harness();
  const store = new Store<DonationSubscription, DonationSubscriptionSnapshot>(DonationSubscription.fromSnapshot);
  const handler = make(
    { findByMonthlyDonation: () => store.find(), save: (s: DonationSubscription) => store.save(s) } as never,
    provider as never,
  );
  return { store, provider, run: () => handler.handle(bus.publish(event as never, context) as never) };
}

const pledged = () =>
  subscriptions(
    (repository, provider) => new MonthlyDonationPledgedIntegrationEventHandler(repository, provider),
    MonthlyDonationPledgedIntegrationEvent.set({ monthlyDonationId: 'm-1', accountId: 'a-1', amount: 500, at: AT }),
  );
const changedTo = (amount: number) =>
  subscriptions(
    (repository, provider) => new MonthlyDonationAmountChangedIntegrationEventHandler(repository, provider),
    MonthlyDonationAmountChangedIntegrationEvent.set({ monthlyDonationId: 'm-1', accountId: 'a-1', amount, at: AT }),
  );
const stopped = () =>
  subscriptions(
    (repository, provider) => new MonthlyDonationStoppedIntegrationEventHandler(repository, provider),
    MonthlyDonationStoppedIntegrationEvent.set({ monthlyDonationId: 'm-1', accountId: 'a-1', at: AT }),
  );

describe('DonationPledgedIntegrationEventHandler, asking the provider (ADR 205)', () => {
  it('asks the provider for the payment while no transaction is open, and starts it', async () => {
    const { store, provider, run } = donations();

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toEqual([{ what: 'createPayment donation-payment:d-1', inTransaction: false }]);
    expect(store.stored).toMatchObject({ status: 'started', providerPaymentId: 'pi_1' });
  });

  it('asks the provider once across a conflict', async () => {
    const { store, provider, run } = donations();
    store.conflicts = 1;

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toHaveLength(1);
    expect(store.stored).toMatchObject({ status: 'started', providerPaymentId: 'pi_1' });
  });

  it('gives no stale answer to a payment another delivery started meanwhile: what it started stands', async () => {
    const { store, provider, run } = donations();
    provider.meanwhile = () => {
      const other = DonationPayment.request({ donationId: 'd-1', amount: 500 }).data as DonationPayment;
      other.beginAtProvider({ id: 'pi_other', payUrl: 'https://p/other' });
      store.stored = other.toSnapshot();
    };

    expect((await run()).status).toBe('SENT');
    expect(store.stored).toMatchObject({ status: 'started', providerPaymentId: 'pi_other' });
  });
});

describe('MonthlyDonationPledgedIntegrationEventHandler, asking the provider (ADR 205)', () => {
  it('asks the provider for the subscription while no transaction is open, and starts it', async () => {
    const { store, provider, run } = pledged();

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toEqual([{ what: 'createSubscription donation-subscription:m-1', inTransaction: false }]);
    expect(store.stored).toMatchObject({ status: 'started', providerId: 'cs_1' });
  });

  it('asks the provider once across a conflict', async () => {
    const { store, provider, run } = pledged();
    store.conflicts = 1;

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toHaveLength(1);
    expect(store.stored).toMatchObject({ status: 'started', providerId: 'cs_1' });
  });

  it('gives no stale answer to a subscription another delivery started meanwhile: what it started stands', async () => {
    const { store, provider, run } = pledged();
    provider.meanwhile = () => {
      const other = DonationSubscription.request({ monthlyDonationId: 'm-1', amount: 500 })
        .data as DonationSubscription;
      other.openAtProvider({ id: 'cs_other', payUrl: 'https://p/other' });
      store.stored = other.toSnapshot();
    };

    expect((await run()).status).toBe('SENT');
    expect(store.stored).toMatchObject({ status: 'started', providerId: 'cs_other' });
  });
});

describe('MonthlyDonationAmountChangedIntegrationEventHandler, asking the provider (ADR 205)', () => {
  it('asks the provider to change the amount while no transaction is open, and keeps the amount', async () => {
    const { store, provider, run } = changedTo(900);
    store.stored = charged();

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toEqual([{ what: 'changeSubscriptionAmount sub_1 900', inTransaction: false }]);
    expect(store.stored).toMatchObject({ amount: 900 });
  });

  it('asks the provider once across a conflict', async () => {
    const { store, provider, run } = changedTo(900);
    store.stored = charged();
    store.conflicts = 1;

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toHaveLength(1);
    expect(store.stored).toMatchObject({ amount: 900 });
  });

  it('keeps no stale change of a page when a month named the subscription meanwhile: the fact is tried again', async () => {
    const { store, provider, run } = changedTo(900);
    store.stored = started();
    provider.meanwhile = () => {
      store.stored = charged();
    };

    const done = await run();

    expect(done.status).toBe('ERROR');
    expect((done.result?.error as { type?: string }).type).toBe('ConcurrencyConflict');
    expect(provider.asked.map(asked => asked.what)).toEqual(['changeSubscriptionAmount cs_1 900']);
    expect(store.stored).toMatchObject({ amount: 500, providerSubscriptionId: 'sub_1' });
  });
});

describe('MonthlyDonationStoppedIntegrationEventHandler, asking the provider (ADR 205)', () => {
  it('asks the provider to end the subscription while no transaction is open, and cancels it', async () => {
    const { store, provider, run } = stopped();
    store.stored = charged();

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toEqual([{ what: 'endSubscription sub_1', inTransaction: false }]);
    expect(store.stored).toMatchObject({ status: 'cancelled' });
  });

  it('asks the provider once across a conflict', async () => {
    const { store, provider, run } = stopped();
    store.stored = charged();
    store.conflicts = 1;

    expect((await run()).status).toBe('SENT');
    expect(provider.asked).toHaveLength(1);
    expect(store.stored).toMatchObject({ status: 'cancelled' });
  });

  it('keeps no stale end of a page when a month named the subscription meanwhile: the fact is tried again', async () => {
    const { store, provider, run } = stopped();
    store.stored = started();
    provider.meanwhile = () => {
      store.stored = charged();
    };

    const done = await run();

    expect(done.status).toBe('ERROR');
    expect((done.result?.error as { type?: string }).type).toBe('ConcurrencyConflict');
    expect(provider.asked.map(asked => asked.what)).toEqual(['endSubscription cs_1']);
    expect(store.stored).toMatchObject({ status: 'active', providerSubscriptionId: 'sub_1' });
  });
});
