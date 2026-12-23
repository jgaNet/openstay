import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { CardCheck, CardCheckSnapshot } from '@Contexts/Payments/Domain/CardCheck/CardCheck';

import { VerifyCardCommandEvent } from './VerifyCardCommandEvent';
import { VerifyCardCommandHandler } from './VerifyCardCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

/** The traveller's check as storage keeps it: every read is a fresh aggregate, as a transaction reads it. */
class Checks {
  stored: CardCheckSnapshot | null = null;
  /** How many saves refuse with a conflict before one is stored, as a transaction that lost a race does. */
  conflicts = 0;
  async findByAccount(): Promise<CardCheck | null> {
    return this.stored ? CardCheck.fromSnapshot(this.stored) : null;
  }
  async save(check: CardCheck) {
    if (this.conflicts > 0) {
      this.conflicts -= 1;
      throw new ConcurrencyConflictException('Payments', 'the check changed');
    }
    this.stored = check.toSnapshot();
    return Result.ok();
  }
}

/** A provider that says whether a transaction was open when it was asked, and opens a page for every attempt. */
class Provider {
  asked: { idempotencyKey: string; inTransaction: boolean }[] = [];
  /** What happens elsewhere while the provider answers. */
  meanwhile: () => Promise<void> = async () => undefined;
  constructor(private readonly unitOfWork: InMemoryUnitOfWork) {}
  async createCardCheck(request: { idempotencyKey: string }) {
    this.asked.push({ idempotencyKey: request.idempotencyKey, inTransaction: this.unitOfWork.hasActiveTransaction() });
    await this.meanwhile();
    const n = this.asked.length;
    return Result.ok({ id: `cs_${n}`, checkUrl: `https://provider.test/check/${n}` });
  }
}

function setup() {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const checks = new Checks();
  const provider = new Provider(unitOfWork);
  const handler = new VerifyCardCommandHandler(checks as never, provider as never);
  const run = () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'traveller-1', role: Role.USER },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(bus.publish(VerifyCardCommandEvent.set({}), context));
  };
  return { checks, provider, run };
}

describe('VerifyCardCommandHandler, asking the provider (ADR 205)', () => {
  it('asks the provider for the page while no transaction is open, and starts the check on it', async () => {
    const { checks, provider, run } = setup();

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ idempotencyKey: 'card-check:traveller-1:1', inTransaction: false }]);
    expect(checks.stored).toMatchObject({ status: 'started', attempt: 1, providerId: 'cs_1' });
  });

  it('asks the provider once across a conflict, and starts the check on its page', async () => {
    const { checks, provider, run } = setup();
    checks.conflicts = 1;

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toHaveLength(1);
    expect(checks.stored).toMatchObject({ status: 'started', attempt: 1, providerId: 'cs_1' });
  });

  it('gives no stale page to a check that started and ended meanwhile: the attempt asked is not the one to start', async () => {
    const { checks, provider, run } = setup();
    // While the provider answers, another request starts the first attempt, and its page expires: the next attempt is the second.
    provider.meanwhile = async () => {
      provider.meanwhile = async () => undefined;
      const started = CardCheck.startCheck({
        accountId: 'traveller-1',
        provider: { id: 'cs_other', checkUrl: 'https://provider.test/check/other' },
      }).data as CardCheck;
      started.endAttempt('cs_other', 'expired');
      checks.stored = started.toSnapshot();
    };

    const operation = await run();

    expect(operation.status).toBe('ERROR');
    expect((operation.result?.error as { type?: string }).type).toBe('ConcurrencyConflict');
    expect(provider.asked.map(asked => asked.idempotencyKey)).toEqual(['card-check:traveller-1:1']);
    expect(checks.stored).toMatchObject({ status: 'ended', attempt: 1, providerId: 'cs_other' });
  });
});
