import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { Payment, PaymentSnapshot } from '@Contexts/Payments/Domain/Payment/Payment';

import { RequestOwedRefundsCommandEvent } from './RequestOwedRefundsCommandEvent';
import { RequestOwedRefundsCommandHandler } from './RequestOwedRefundsCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

/** A payment made, whose booking lapsed: it owes the whole payment back. */
function owing(): Payment {
  const payment = Payment.due({
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId: 'listing-1',
    amount: 12000,
    dueBy: '2027-03-02T10:00:00.000Z',
  }).data as Payment;
  payment.start({
    id: 'pay_1',
    amount: 12000,
    reference: 'booking-1',
    status: 'requires_payment',
    payUrl: 'https://provider.test/pay/pay_1',
  });
  payment.receiveSucceeded({ amount: 12000, fee: 360 }, NOW);
  payment.lapse(NOW);
  payment.pullDomainEvents();
  return payment;
}

/** The payments as storage keeps them: every read is a fresh aggregate, as a transaction reads it. */
class Payments {
  stored: PaymentSnapshot;
  /** How many saves refuse with a conflict before one is stored, as a transaction that lost a race does. */
  conflicts = 0;
  constructor(payment: Payment) {
    this.stored = payment.toSnapshot();
  }
  read(): Payment {
    return Payment.fromSnapshot(this.stored);
  }
  async findOwedRefunds(): Promise<Payment[]> {
    const payment = this.read();
    return payment.owedRefunds.length > 0 ? [payment] : [];
  }
  async save(payment: Payment) {
    if (this.conflicts > 0) {
      this.conflicts -= 1;
      throw new ConcurrencyConflictException('Payments', 'the payment changed');
    }
    this.stored = payment.toSnapshot();
    return Result.ok();
  }
}

/** A provider that says whether a transaction was open when it was asked, and accepts every refund. */
class Provider {
  asked: { idempotencyKey: string; inTransaction: boolean }[] = [];
  /** What happens elsewhere while the provider answers. */
  meanwhile: () => void = () => undefined;
  constructor(private readonly unitOfWork: InMemoryUnitOfWork) {}
  async refund(request: { payment: string; amount: number; reference: string; idempotencyKey: string }) {
    this.asked.push({ idempotencyKey: request.idempotencyKey, inTransaction: this.unitOfWork.hasActiveTransaction() });
    this.meanwhile();
    return Result.ok({
      id: `re_${this.asked.length}`,
      payment: request.payment,
      amount: request.amount,
      currency: 'EUR',
      reference: request.reference,
      status: 'pending',
    });
  }
}

function setup() {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const payments = new Payments(owing());
  const provider = new Provider(unitOfWork);
  const handler = new RequestOwedRefundsCommandHandler(payments as never, provider as never);
  const run = () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'jobs', role: Role.ADMIN },
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(bus.publish(RequestOwedRefundsCommandEvent.set({}), context));
  };
  return { payments, provider, run };
}

describe('RequestOwedRefundsCommandHandler, asking the provider (ADR 205)', () => {
  it('asks the provider for each refund owed while no transaction is open, and records the refund as pending', async () => {
    const { payments, provider, run } = setup();

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toEqual([{ idempotencyKey: expect.stringMatching(/:1$/), inTransaction: false }]);
    expect(payments.read().refunds).toEqual([expect.objectContaining({ status: 'pending', providerRefundId: 're_1' })]);
  });

  it('asks the provider once across a conflict, and records its answer on the run that wins', async () => {
    const { payments, provider, run } = setup();
    payments.conflicts = 1;

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(provider.asked).toHaveLength(1);
    expect(payments.read().refunds).toEqual([expect.objectContaining({ status: 'pending', providerRefundId: 're_1' })]);
  });

  it('gives no stale answer to a refund owed again under a new key meanwhile: it is left owed for the next run', async () => {
    const { payments, provider, run } = setup();
    // While the provider answers, the refund is asked, fails, and is owed again under the next key: the answer is not its own.
    provider.meanwhile = () => {
      provider.meanwhile = () => undefined;
      const payment = payments.read();
      const refund = payment.owedRefunds[0]!;
      payment.requestRefund(refund.id, {
        id: 're_other',
        payment: 'pay_1',
        amount: refund.amount,
        reference: 'booking-1',
        status: 'pending',
      });
      payment.receiveRefundFailed({ id: 're_other', amount: refund.amount });
      payments.stored = payment.toSnapshot();
    };

    const operation = await run();

    expect(operation.status).toBe('SUCCESS');
    expect(operation.result?.data).toEqual({ requested: 0 });
    expect(payments.read().refunds).toEqual([
      expect.objectContaining({ status: 'owed', attempt: 2, providerRefundId: null }),
    ]);
  });
});
