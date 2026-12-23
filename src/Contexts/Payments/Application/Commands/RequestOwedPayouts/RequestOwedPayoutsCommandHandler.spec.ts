import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { Payout, PayoutSnapshot } from '@Contexts/Payments/Domain/Payout/Payout';

import { RequestOwedPayoutsCommandEvent } from './RequestOwedPayoutsCommandEvent';
import { RequestOwedPayoutsCommandHandler } from './RequestOwedPayoutsCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

/** A payout an earlier run opened and committed: owed, its amount, currency, account and key fixed. */
function owed(): Payout {
  return Payout.owe({
    hostId: 'host-1',
    providerAccountId: 'acct_1',
    owedOn: '2027-02-28',
    bookings: [{ bookingId: 'booking-1', amount: 9000 }],
    attempt: 1,
  }).data as Payout;
}

/** The payouts as storage keeps them: every read is a fresh aggregate, as a transaction reads it. */
class Payouts {
  stored: PayoutSnapshot;
  /** How many saves refuse with a conflict before one is stored, as a transaction that lost a race does. */
  conflicts = 0;
  constructor(payout: Payout) {
    this.stored = payout.toSnapshot();
  }
  read(): Payout {
    return Payout.fromSnapshot(this.stored);
  }
  async findOwed(): Promise<Payout[]> {
    const payout = this.read();
    return payout.status === 'owed' ? [payout] : [];
  }
  async findByHostOn(): Promise<Payout[]> {
    return [];
  }
  async findByReference(): Promise<Payout[]> {
    return [];
  }
  async save(payout: Payout) {
    if (this.conflicts > 0) {
      this.conflicts -= 1;
      throw new ConcurrencyConflictException('Payments', 'the payout changed');
    }
    this.stored = payout.toSnapshot();
    return Result.ok();
  }
}

/** A provider that says whether a transaction was open when it was asked, and accepts every payout. */
class Provider {
  asked: { idempotencyKey: string; inTransaction: boolean }[] = [];
  /** What happens elsewhere while the provider answers. */
  meanwhile: () => void = () => undefined;
  constructor(private readonly unitOfWork: InMemoryUnitOfWork) {}
  async payout(request: {
    account: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }) {
    this.asked.push({ idempotencyKey: request.idempotencyKey, inTransaction: this.unitOfWork.hasActiveTransaction() });
    this.meanwhile();
    const { account, amount, currency, reference } = request;
    return Result.ok({ id: `po_${this.asked.length}`, account, amount, currency, reference, status: 'pending' });
  }
}

function setup() {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const payouts = new Payouts(owed());
  const provider = new Provider(unitOfWork);
  const pause = { paused: false };
  const handler = new RequestOwedPayoutsCommandHandler(
    { findPayableToHosts: async () => [] } as never,
    payouts as never,
    { findByHost: async () => ({ status: 'enabled', providerAccountId: 'acct_1', schedule: 'daily' }) } as never,
    provider as never,
    () => NOW,
    { current: async () => ({ ...pause }) } as never,
    { findByHost: async () => null } as never,
  );
  const run = () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'jobs', role: Role.ADMIN },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(bus.publish(RequestOwedPayoutsCommandEvent.set({}), context));
  };
  return { payouts, provider, pause, run };
}

describe('RequestOwedPayoutsCommandHandler, asking the provider (ADR 205)', () => {
  it('asks the provider for each payout owed while no transaction is open, and records the payout as pending', async () => {
    const { payouts, provider, run } = setup();

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ idempotencyKey: 'payout:booking-1:1', inTransaction: false }]);
    expect(payouts.read().toSnapshot()).toMatchObject({ status: 'pending', providerPayoutId: 'po_1' });
  });

  it('asks the provider once across a conflict, and records its answer on the run that wins', async () => {
    const { payouts, provider, run } = setup();
    payouts.conflicts = 1;

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toHaveLength(1);
    expect(payouts.read().toSnapshot()).toMatchObject({ status: 'pending', providerPayoutId: 'po_1' });
  });

  it('gives no stale answer to a payout that is no longer owed: what another run recorded meanwhile stands', async () => {
    const { payouts, provider, run } = setup();
    // While the provider answers, another run records the payout as asked, and the provider says it failed.
    provider.meanwhile = () => {
      provider.meanwhile = () => undefined;
      const payout = payouts.read();
      payout.requestPayout(
        { id: 'po_other', account: 'acct_1', amount: 9000, currency: 'EUR', reference: 'booking-1', status: 'pending' },
        NOW,
      );
      payout.receiveFailed();
      payouts.stored = payout.toSnapshot();
    };

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(operation.result?.data).toEqual({ requested: 0 });
    expect(payouts.read().toSnapshot()).toMatchObject({ status: 'failed', providerPayoutId: 'po_other' });
  });

  it('records nothing once payouts were paused after the provider was asked (I5): the payout stays owed for the next run', async () => {
    const { payouts, provider, pause, run } = setup();
    provider.meanwhile = () => {
      pause.paused = true;
    };

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(operation.result?.data).toEqual({ requested: 0, paused: true });
    expect(payouts.read().status).toBe('owed');
  });

  it('asks nothing of the provider while payouts are paused', async () => {
    const { provider, pause, run } = setup();
    pause.paused = true;

    expect((await run()).status).toBe('SUCCESS');
    expect(provider.asked).toEqual([]);
  });
});
