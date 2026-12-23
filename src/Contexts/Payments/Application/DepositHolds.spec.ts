import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Event, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import {
  BookingCancelledIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { DepositCaptureDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/DepositIntegrationEvents';
import { Role } from '@SharedKernel/Domain';

import { HoldDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/HoldDeposits/HoldDepositsCommandEvent';
import { HoldDepositsCommandHandler } from '@Contexts/Payments/Application/Commands/HoldDeposits/HoldDepositsCommandHandler';
import { ReleaseDepositsCommandEvent } from '@Contexts/Payments/Application/Commands/ReleaseDeposits/ReleaseDepositsCommandEvent';
import { ReleaseDepositsCommandHandler } from '@Contexts/Payments/Application/Commands/ReleaseDeposits/ReleaseDepositsCommandHandler';
import { RetryDepositHoldCommandEvent } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandEvent';
import { RetryDepositHoldCommandHandler } from '@Contexts/Payments/Application/Commands/RetryDepositHold/RetryDepositHoldCommandHandler';
import { BookingCancelledDepositHandler } from '@Contexts/Payments/Application/Events/BookingCancelledDepositHandler';
import { BookingLapsedDepositHandler } from '@Contexts/Payments/Application/Events/BookingLapsedDepositHandler';
import { DepositCaptureDecidedHandler } from '@Contexts/Payments/Application/Events/DepositCaptureDecidedHandler';
import { IPaymentProvider, ProviderDepositHold } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { Deposit, DepositSnapshot } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

const NOW = new Date('2026-12-23T10:00:00.000Z');

/** A deposit of booking `bookingId`, asked and due to be held today unless `fields` say otherwise. */
function snapshot(bookingId: string, fields: Partial<DepositSnapshot> = {}): DepositSnapshot {
  return {
    id: `dep-${bookingId}`,
    bookingId,
    listingId: 'listing-1',
    travellerId: 'traveller-1',
    hostId: 'host-1',
    amount: 50000,
    currency: 'EUR',
    startsOn: '2026-12-24',
    endsOn: '2026-12-25',
    status: 'requested',
    holdId: null,
    attempts: 0,
    heldAt: null,
    failure: null,
    claimId: null,
    captured: null,
    paidOutAt: null,
    version: 1,
    ...fields,
  };
}

/** Held since a week, its event over since four days: due to be released today. */
const HELD = { status: 'held', holdId: 'hold-1', heldAt: '2026-12-16T10:00:00.000Z', endsOn: '2026-12-19' } as const;

/**
 * The deposits as storage keeps them: each save checks the version it was read at, as PostgreSQL does. `conflicts` saves are refused
 * as if another transaction had won the race; `afterFirstRead` runs once, after the first read, as another transaction that commits
 * meanwhile.
 */
class Deposits implements IDepositRepository {
  readonly rows = new Map<string, DepositSnapshot>();
  conflicts = 0;
  afterFirstRead?: () => void;

  constructor(...snapshots: DepositSnapshot[]) {
    for (const each of snapshots) this.rows.set(each.bookingId, each);
  }

  #read(found: DepositSnapshot[]): Deposit[] {
    const deposits = found.map(each => Deposit.fromSnapshot({ ...each }));
    const meanwhile = this.afterFirstRead;
    this.afterFirstRead = undefined;
    meanwhile?.();
    return deposits;
  }

  async findByBooking(bookingId: string): Promise<Deposit | null> {
    const row = this.rows.get(bookingId);
    return this.#read(row ? [row] : [])[0] ?? null;
  }

  async findDueToHold(today: string): Promise<Deposit[]> {
    return this.#read(
      [...this.rows.values()].filter(
        each => each.status === 'requested' && Deposit.fromSnapshot({ ...each }).holdOn <= today,
      ),
    );
  }

  async findDueToRelease(today: string): Promise<Deposit[]> {
    const due = [...this.rows.values()].filter(each => Deposit.fromSnapshot({ ...each }).dueToRelease(today));
    return this.#read(due);
  }

  async findOwedToHost(): Promise<Deposit[]> {
    return this.#read([...this.rows.values()].filter(each => Deposit.fromSnapshot({ ...each }).owedToHost));
  }

  async save(deposit: Deposit): Promise<IResult<undefined>> {
    const next = deposit.toSnapshot();
    const stored = this.rows.get(next.bookingId);
    if (this.conflicts > 0 || (stored && stored.version !== next.version)) {
      this.conflicts = Math.max(0, this.conflicts - 1);
      return Result.fail(new ConcurrencyConflictException('Payments', 'Deposit changed', { id: next.id }));
    }
    this.rows.set(next.bookingId, { ...next, version: next.version + 1 });
    return Result.ok();
  }

  /** Another transaction changes the deposit of `bookingId` and commits. */
  change(bookingId: string, how: (deposit: Deposit) => void): void {
    const deposit = Deposit.fromSnapshot({ ...(this.rows.get(bookingId) as DepositSnapshot) });
    how(deposit);
    const next = deposit.toSnapshot();
    this.rows.set(bookingId, { ...next, version: next.version + 1 });
  }
}

/**
 * A unit of work that knows the units of work of the reactions it starts (`another()`, ADR 30), so that whether a transaction is open
 * is asked of all of them: a reaction runs in a transaction of its own, on a unit of work of its own.
 */
class UnitsOfWork extends InMemoryUnitOfWork {
  constructor(private readonly all: UnitsOfWork[] = []) {
    super([], new InMemoryOutbox());
    all.push(this);
  }

  override another(): UnitsOfWork {
    return new UnitsOfWork(this.all);
  }

  anyTransaction(): boolean {
    return this.all.some(each => each.hasActiveTransaction());
  }
}

/** A provider that says, for each asking, whether a transaction was open; `meanwhile` runs once, while it is asked. */
class Provider {
  asked: { call: string; key: string; inTransaction: boolean }[] = [];
  meanwhile?: () => void;
  hold: ProviderDepositHold['status'] = 'held';

  constructor(private readonly unitOfWork: UnitsOfWork) {}

  #asked(call: string, key: string): void {
    this.asked.push({ call, key, inTransaction: this.unitOfWork.anyTransaction() });
    const meanwhile = this.meanwhile;
    this.meanwhile = undefined;
    meanwhile?.();
  }

  async holdDeposit(request: { amount: number; currency: string; idempotencyKey: string }) {
    this.#asked('hold', request.idempotencyKey);
    const status = this.hold;
    return Result.ok({ id: 'hold-1', amount: request.amount, currency: request.currency, reference: '', status });
  }

  async releaseDeposit(request: { idempotencyKey: string }) {
    this.#asked('release', request.idempotencyKey);
    return Result.ok(undefined);
  }

  async captureDeposit(request: { idempotencyKey: string }) {
    this.#asked('capture', request.idempotencyKey);
    return Result.ok(undefined);
  }

  async payout(request: { idempotencyKey: string }) {
    this.#asked('payout', request.idempotencyKey);
    return Result.ok({ id: 'po-1' });
  }
}

const checks = {
  findByAccount: async () => ({ status: 'verified', toSnapshot: () => ({ providerId: 'cc-1' }) }),
} as never;
const accounts = { findByHost: async () => ({ status: 'enabled', providerAccountId: 'acct-1' }) } as never;

function setup(...snapshots: DepositSnapshot[]) {
  const unitOfWork = new UnitsOfWork();
  const deposits = new Deposits(...snapshots);
  const provider = new Provider(unitOfWork);
  const asProvider = provider as unknown as IPaymentProvider;
  const run = (handler: { handle: (operation: never) => Promise<unknown> }, event: Event<unknown>, by?: string) => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const auth = by ? { subjectId: by, role: Role.USER } : {};
    const context = new ExecutionContext({ traceId: 'trace', auth, eventBus: bus, unitOfWork });
    return handler.handle(bus.publish(event as never, context) as never) as Promise<{
      status: string;
      result?: { data?: unknown; error?: unknown };
    }>;
  };
  return { deposits, provider, asProvider, run };
}

const typeOf = (error: unknown) => (error as { type?: string } | undefined)?.type;
const statusOf = (deposits: Deposits, bookingId: string) => deposits.rows.get(bookingId)?.status;

describe('HoldDeposits asks the provider before the sweep’s transaction opens (ADR 205)', () => {
  it('asks a hold for each deposit of the batch while no transaction is open, and settles each on its own answer', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1'), snapshot('b-2'));
    const handler = new HoldDepositsCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, HoldDepositsCommandEvent.set({}));

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([
      { call: 'hold', key: 'deposit:b-1:hold:1', inTransaction: false },
      { call: 'hold', key: 'deposit:b-2:hold:1', inTransaction: false },
    ]);
    expect(operation.result?.data).toEqual({ held: 2 });
    expect([statusOf(deposits, 'b-1'), statusOf(deposits, 'b-2')]).toEqual(['held', 'held']);
  });

  it('gives no answer to a deposit let go of while its hold was asked, and settles the others', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1'), snapshot('b-2'));
    provider.meanwhile = () => deposits.change('b-1', deposit => deposit.letGoOfHold(NOW));
    const handler = new HoldDepositsCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, HoldDepositsCommandEvent.set({}));

    // The two holds asked outside; the one made for the deposit let go of is released in the transaction, a race's path only.
    expect(provider.asked.map(each => [each.call, each.inTransaction])).toEqual([
      ['hold', false],
      ['hold', false],
      ['release', true],
    ]);
    expect(operation.result?.data).toEqual({ held: 1 });
    expect(deposits.rows.get('b-1')).toMatchObject({ status: 'released', holdId: null, attempts: 0 });
    expect(statusOf(deposits, 'b-2')).toBe('held');
  });
});

describe('A hold made for a deposit let go of meanwhile is nobody’s, and is released', () => {
  it('releases at the provider the hold made for a deposit its cancellation let go of while the hold was asked', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1'));
    provider.meanwhile = () => deposits.change('b-1', deposit => deposit.letGoOfHold(NOW));
    const handler = new HoldDepositsCommandHandler(deposits, checks, asProvider, () => NOW);

    await run(handler, HoldDepositsCommandEvent.set({}));

    expect(provider.asked.map(each => each.call)).toEqual(['hold', 'release']);
    expect(provider.asked[1]?.key).toBe('deposit:b-1:release:deposit:b-1:hold:1');
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });

  it('releases nothing for a deposit that took its hold, or failed to save it and is asked again', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1'));
    deposits.conflicts = 1;
    const handler = new HoldDepositsCommandHandler(deposits, checks, asProvider, () => NOW);

    await run(handler, HoldDepositsCommandEvent.set({}));

    expect(provider.asked.map(each => each.call)).toEqual(['hold']);
  });
});

describe('A hold the provider released while a damage was declared is let go of all the same', () => {
  it('lets go of a deposit claimed while its release was asked: the provider holds nothing for it any more', async () => {
    // Held two days ago: a claim keeps it until the provider's hold ends, so once claimed the sweep no longer finds it due.
    const { deposits, provider, asProvider, run } = setup(
      snapshot('b-1', { ...HELD, heldAt: '2026-12-21T10:00:00.000Z' }),
    );
    provider.meanwhile = () => deposits.change('b-1', deposit => deposit.markDamageClaimed('claim-1'));
    const handler = new ReleaseDepositsCommandHandler(deposits, accounts, asProvider, () => NOW);

    const operation = await run(handler, ReleaseDepositsCommandEvent.set({}));

    expect(provider.asked.map(each => each.call)).toEqual(['release']);
    expect(operation.result?.data).toEqual({ released: 1, paid: 0 });
    expect(deposits.rows.get('b-1')).toMatchObject({ status: 'released', claimId: 'claim-1' });
  });
});

describe('ReleaseDeposits asks the provider before the sweep’s transaction opens (ADR 205)', () => {
  const owed = snapshot('b-2', { ...HELD, status: 'captured', claimId: 'claim-2', captured: 20000 });

  it('releases the holds due and pays the hosts what they are owed while no transaction is open', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', HELD), owed);
    const handler = new ReleaseDepositsCommandHandler(deposits, accounts, asProvider, () => NOW);

    const operation = await run(handler, ReleaseDepositsCommandEvent.set({}));

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([
      { call: 'release', key: 'deposit:b-1:release', inTransaction: false },
      { call: 'payout', key: 'deposit:b-2:payout', inTransaction: false },
    ]);
    expect(operation.result?.data).toEqual({ released: 1, paid: 1 });
    expect(statusOf(deposits, 'b-1')).toBe('released');
    expect(deposits.rows.get('b-2')?.paidOutAt).toBe(NOW.toISOString());
  });

  it('records no release for a deposit its cancellation let go of while the provider was asked', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', HELD));
    provider.meanwhile = () => deposits.change('b-1', deposit => deposit.letGoOfHold(NOW));
    const handler = new ReleaseDepositsCommandHandler(deposits, accounts, asProvider, () => NOW);

    const operation = await run(handler, ReleaseDepositsCommandEvent.set({}));

    expect(provider.asked.map(each => each.inTransaction)).toEqual([false]);
    expect(operation.result?.data).toEqual({ released: 0, paid: 0 });
    expect(deposits.rows.get('b-1')?.version).toBe(2);
  });
});

describe('RetryDepositHold asks the provider before its transaction opens (ADR 205)', () => {
  const failed = snapshot('b-1', { status: 'hold-failed', attempts: 1, failure: 'card_declined' });
  const retry = RetryDepositHoldCommandEvent.set({ bookingId: 'b-1' });

  it('asks the hold again while no transaction is open, under the key the deposit waits for', async () => {
    const { deposits, provider, asProvider, run } = setup(failed);
    const handler = new RetryDepositHoldCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, retry, 'traveller-1');

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ call: 'hold', key: 'deposit:b-1:hold:2', inTransaction: false }]);
    expect(statusOf(deposits, 'b-1')).toBe('held');
  });

  it('asks the provider once across a conflict’s retry', async () => {
    const { deposits, provider, asProvider, run } = setup(failed);
    deposits.conflicts = 1;
    const handler = new RetryDepositHoldCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, retry, 'traveller-1');

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toHaveLength(1);
    expect(statusOf(deposits, 'b-1')).toBe('held');
  });

  it('gives no answer to a deposit asked again meanwhile under another key: a conflict, the deposit as the other asking left it', async () => {
    const { deposits, provider, asProvider, run } = setup(failed);
    provider.meanwhile = () =>
      deposits.change('b-1', deposit =>
        deposit.settleHold({ id: '', amount: 50000, currency: 'EUR', reference: '', status: 'failed' }, NOW),
      );
    const handler = new RetryDepositHoldCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, retry, 'traveller-1');

    expect(operation.status).toBe('ERROR');
    expect(typeOf(operation.result?.error)).toBe('ConcurrencyConflict');
    expect(provider.asked).toEqual([{ call: 'hold', key: 'deposit:b-1:hold:2', inTransaction: false }]);
    expect(deposits.rows.get('b-1')).toMatchObject({ status: 'hold-failed', attempts: 2, holdId: null });
  });

  it('asks nothing for a caller who is not the deposit’s traveller, and refuses them', async () => {
    const { deposits, provider, asProvider, run } = setup(failed);
    const handler = new RetryDepositHoldCommandHandler(deposits, checks, asProvider, () => NOW);

    const operation = await run(handler, retry, 'someone-else');

    expect(operation.status).toBe('ERROR');
    expect(provider.asked).toEqual([]);
  });
});

describe('A cancelled or lapsed booking’s deposit is released before the reaction’s transaction opens (ADR 205)', () => {
  const cancelled = () =>
    BookingCancelledIntegrationEvent.set({
      bookingId: 'b-1',
      travellerId: 'traveller-1',
      by: 'traveller',
      refundable: 0,
      cancelledAt: NOW.toISOString(),
    });

  it('releases the hold while no transaction is open, then lets go of the deposit', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', HELD));
    const handler = new BookingCancelledDepositHandler(deposits, asProvider, () => NOW);

    expect((await run(handler, cancelled())).status).toBe('SENT');
    expect(provider.asked).toEqual([{ call: 'release', key: 'deposit:b-1:release', inTransaction: false }]);
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });

  it('releases once across a conflict’s retry', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', HELD));
    deposits.conflicts = 1;
    const handler = new BookingCancelledDepositHandler(deposits, asProvider, () => NOW);

    expect((await run(handler, cancelled())).status).toBe('SENT');
    expect(provider.asked).toHaveLength(1);
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });

  it('lets go of nothing when the deposit was held meanwhile: the fact is tried again, and its hold released then', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1'));
    deposits.afterFirstRead = () =>
      deposits.change('b-1', deposit =>
        deposit.settleHold({ id: 'hold-1', amount: 50000, currency: 'EUR', reference: '', status: 'held' }, NOW),
      );
    const handler = new BookingCancelledDepositHandler(deposits, asProvider, () => NOW);

    const first = await run(handler, cancelled());

    expect(first.status).toBe('ERROR');
    expect(typeOf(first.result?.error)).toBe('ConcurrencyConflict');
    expect(provider.asked).toEqual([]);
    expect(statusOf(deposits, 'b-1')).toBe('held');

    expect((await run(handler, cancelled())).status).toBe('SENT');
    expect(provider.asked).toEqual([{ call: 'release', key: 'deposit:b-1:release', inTransaction: false }]);
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });

  it('releases a lapsed booking’s hold while no transaction is open', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', HELD));
    const handler = new BookingLapsedDepositHandler(deposits, asProvider, () => NOW);

    expect((await run(handler, BookingLapsedIntegrationEvent.set({ bookingId: 'b-1' }))).status).toBe('SENT');
    expect(provider.asked).toEqual([{ call: 'release', key: 'deposit:b-1:release', inTransaction: false }]);
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });
});

describe('A damage decided is taken from the deposit before the reaction’s transaction opens (ADR 205)', () => {
  const claimed = snapshot('b-1', { ...HELD, claimId: 'claim-1', endsOn: '2026-12-22' });
  const decided = (amount: number) =>
    DepositCaptureDecidedIntegrationEvent.set({ claimId: 'claim-1', bookingId: 'b-1', amount, at: NOW.toISOString() });

  it('takes the amount and pays it to the host while no transaction is open, then notes both on the deposit', async () => {
    const { deposits, provider, asProvider, run } = setup(claimed);
    const handler = new DepositCaptureDecidedHandler(deposits, accounts, asProvider, () => NOW);

    expect((await run(handler, decided(20000))).status).toBe('SENT');
    expect(provider.asked).toEqual([
      { call: 'capture', key: 'deposit:b-1:capture:claim-1', inTransaction: false },
      { call: 'payout', key: 'deposit:b-1:payout', inTransaction: false },
    ]);
    expect(deposits.rows.get('b-1')).toMatchObject({
      status: 'captured',
      captured: 20000,
      paidOutAt: NOW.toISOString(),
    });
  });

  it('lets all of it go, at the provider while no transaction is open, when nothing is taken', async () => {
    const { deposits, provider, asProvider, run } = setup(claimed);
    const handler = new DepositCaptureDecidedHandler(deposits, accounts, asProvider, () => NOW);

    expect((await run(handler, decided(0))).status).toBe('SENT');
    expect(provider.asked).toEqual([{ call: 'release', key: 'deposit:b-1:release', inTransaction: false }]);
    expect(statusOf(deposits, 'b-1')).toBe('released');
  });

  it('takes and pays once across a conflict’s retry', async () => {
    const { deposits, provider, asProvider, run } = setup(claimed);
    deposits.conflicts = 1;
    const handler = new DepositCaptureDecidedHandler(deposits, accounts, asProvider, () => NOW);

    expect((await run(handler, decided(20000))).status).toBe('SENT');
    expect(provider.asked.map(each => each.call)).toEqual(['capture', 'payout']);
    expect(statusOf(deposits, 'b-1')).toBe('captured');
  });

  it('takes nothing on an answer asked before the deposit was claimed: the fact is tried again, and taken then', async () => {
    const { deposits, provider, asProvider, run } = setup(snapshot('b-1', { ...HELD, endsOn: '2026-12-22' }));
    deposits.afterFirstRead = () => deposits.change('b-1', deposit => deposit.markDamageClaimed('claim-1'));
    const handler = new DepositCaptureDecidedHandler(deposits, accounts, asProvider, () => NOW);

    const first = await run(handler, decided(20000));

    expect(first.status).toBe('ERROR');
    expect(typeOf(first.result?.error)).toBe('ConcurrencyConflict');
    expect(provider.asked).toEqual([]);
    expect(statusOf(deposits, 'b-1')).toBe('held');

    expect((await run(handler, decided(20000))).status).toBe('SENT');
    expect(provider.asked.map(each => [each.call, each.inTransaction])).toEqual([
      ['capture', false],
      ['payout', false],
    ]);
    expect(statusOf(deposits, 'b-1')).toBe('captured');
  });
});
