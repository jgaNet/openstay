import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { PayoutAccountSnapshot as Snapshot } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';

import { OpenPayoutAccountCommandEvent } from './OpenPayoutAccountCommandEvent';
import { OpenPayoutAccountCommandHandler } from './OpenPayoutAccountCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

/** A pending account of the host's, opened at the provider as `providerAccountId`. */
function pending(providerAccountId: string): Snapshot {
  return (
    PayoutAccount.create({
      hostId: 'host-1',
      providerAccountId,
      status: 'pending',
      onboardingUrl: `https://provider.test/onboard/${providerAccountId}/first`,
    }).data as PayoutAccount
  ).toSnapshot();
}

/** The host's account as storage keeps it: every read is a fresh aggregate, as a transaction reads it. */
class Accounts {
  stored: Snapshot | null = null;
  /** How many saves refuse with a conflict before one is stored, as a transaction that lost a race does. */
  conflicts = 0;
  async findByHost(): Promise<PayoutAccount | null> {
    return this.stored ? PayoutAccount.fromSnapshot(this.stored) : null;
  }
  async save(account: PayoutAccount) {
    if (this.conflicts > 0) {
      this.conflicts -= 1;
      throw new ConcurrencyConflictException('Payments', 'the account changed');
    }
    this.stored = account.toSnapshot();
    return Result.ok();
  }
}

/** A provider that says whether a transaction was open when it was asked. */
class Provider {
  asked: { what: string; inTransaction: boolean }[] = [];
  /** What happens elsewhere while the provider answers. */
  meanwhile: () => void = () => undefined;
  constructor(private readonly unitOfWork: InMemoryUnitOfWork) {}
  async openAccount() {
    this.asked.push({ what: 'openAccount', inTransaction: this.unitOfWork.hasActiveTransaction() });
    this.meanwhile();
    return Result.ok({ id: 'acct_1', status: 'pending', onboardingUrl: 'https://provider.test/onboard/acct_1/first' });
  }
  async onboardingLink({ account }: { account: string }) {
    this.asked.push({ what: `onboardingLink ${account}`, inTransaction: this.unitOfWork.hasActiveTransaction() });
    this.meanwhile();
    return Result.ok(`https://provider.test/onboard/${account}/now`);
  }
}

function setup() {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const accounts = new Accounts();
  const provider = new Provider(unitOfWork);
  const handler = new OpenPayoutAccountCommandHandler(
    accounts as never,
    { isHost: async () => true } as never,
    provider as never,
  );
  const run = () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'host-1', role: Role.USER },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(bus.publish(OpenPayoutAccountCommandEvent.set({}), context));
  };
  return { accounts, provider, run };
}

describe('OpenPayoutAccountCommandHandler, asking the provider (ADR 205)', () => {
  it('opens the account at the provider while no transaction is open, and keeps it', async () => {
    const { accounts, provider, run } = setup();

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ what: 'openAccount', inTransaction: false }]);
    expect(accounts.stored).toMatchObject({ providerAccountId: 'acct_1', status: 'pending' });
  });

  it('asks the provider for a pending account’s new link while no transaction is open, and answers with it', async () => {
    const { accounts, provider, run } = setup();
    accounts.stored = pending('acct_1');

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ what: 'onboardingLink acct_1', inTransaction: false }]);
    expect(operation.result?.data).toMatchObject({ onboardingUrl: 'https://provider.test/onboard/acct_1/now' });
  });

  it('opens the account at the provider once across a conflict', async () => {
    const { accounts, provider, run } = setup();
    accounts.conflicts = 1;

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toHaveLength(1);
    expect(accounts.stored).toMatchObject({ providerAccountId: 'acct_1' });
  });

  it('keeps no stale answer for an account opened meanwhile by another request: the command is decided again', async () => {
    const { accounts, provider, run } = setup();
    provider.meanwhile = () => {
      provider.meanwhile = () => undefined;
      accounts.stored = pending('acct_other');
    };

    const operation = await run();

    expect(operation.status).toBe('ERROR');
    expect((operation.result?.error as { type?: string }).type).toBe('ConcurrencyConflict');
    expect(accounts.stored).toMatchObject({ providerAccountId: 'acct_other' });
  });
});
