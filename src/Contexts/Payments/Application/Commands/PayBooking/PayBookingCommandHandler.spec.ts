import { EventEmitter } from 'events';

import { ExecutionContext, OperationStatus } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { PayBookingCommandEvent } from './PayBookingCommandEvent';
import { PayBookingCommandHandler } from './PayBookingCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
/** No host is a test account (ADR 212). */
const noTesters = { isTester: async () => false };

const context = {
  auth: { subjectId: 'traveller-1', role: Role.USER },
  afterCommit: () => undefined,
  eventBus: { publish: () => undefined },
} as unknown as ExecutionContext;

function ports(total: number | null, hostId: string | null = null) {
  const payment = Payment.due({
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId: 'listing-1',
    hostId,
    amount: 12000,
    dueBy: '2027-03-02T10:00:00.000Z',
  }).data as Payment;
  payment.pullDomainEvents();
  const asked: number[] = [];
  return {
    asked,
    payments: { findByBooking: async () => payment, save: async () => Result.ok() } as never,
    provider: {
      createPayment: async (request: { amount: number; reference: string }) => (
        asked.push(request.amount),
        Result.ok({
          id: 'pay_1',
          amount: request.amount,
          reference: request.reference,
          status: 'requires_payment',
          payUrl: 'https://provider.test/pay/pay_1',
        })
      ),
    } as never,
    approvals: {} as never,
    totals: { totalOf: async () => total },
  };
}

describe('PayBookingCommandHandler: the total Booking states now (ADR 156)', () => {
  it('asks the provider for the payment while its amount is the booking’s total', async () => {
    const { asked, payments, provider, approvals, totals } = ports(12000);
    const handler = new PayBookingCommandHandler(payments, provider, approvals, () => NOW, totals, noTesters);
    const result = await handler.execute(PayBookingCommandEvent.set({ bookingId: 'booking-1' }), context);
    expect(result.isSuccess()).toBe(true);
    expect(asked).toEqual([12000]);
  });

  it('refuses PaymentTotalChanged, and asks the provider for nothing, when a move left the payment behind', async () => {
    const { asked, payments, provider, approvals, totals } = ports(15000);
    const handler = new PayBookingCommandHandler(payments, provider, approvals, () => NOW, totals, noTesters);
    const result = await handler.execute(PayBookingCommandEvent.set({ bookingId: 'booking-1' }), context);
    expect((result.error as { type?: string }).type).toBe('PaymentTotalChanged');
    expect(asked).toEqual([]);
  });
});

describe('PayBookingCommandHandler: a test listing (ADR 212)', () => {
  it('refuses PaymentOfATestListing, and asks the provider for nothing, when the host is a test account', async () => {
    const { asked, payments, provider, approvals, totals } = ports(12000, 'test-host');
    const testers = { isTester: async (id: string) => id === 'test-host' };
    const handler = new PayBookingCommandHandler(payments, provider, approvals, () => NOW, totals, testers);
    const result = await handler.execute(PayBookingCommandEvent.set({ bookingId: 'booking-1' }), context);
    expect((result.error as { type?: string }).type).toBe('PaymentOfATestListing');
    expect(asked).toEqual([]);
  });
});

describe('PayBookingCommandHandler: the provider asked outside the transaction (ADR 202)', () => {
  /** A unit of work that says when its transaction opens and ends, beside the provider's requests. */
  function recorded(total: number, change?: (payment: Payment) => void) {
    const steps: string[] = [];
    const wiring = ports(total);
    const payment = Payment.due({
      bookingId: 'booking-1',
      travellerId: 'traveller-1',
      listingId: 'listing-1',
      amount: 12000,
      dueBy: '2027-03-02T10:00:00.000Z',
    }).data as Payment;
    payment.pullDomainEvents();
    let reads = 0;
    const payments = {
      findByBooking: async () => {
        // The second reading is the transaction's: what another request changed meanwhile shows there.
        if (++reads === 2) change?.(payment);
        return payment;
      },
      save: async () => (steps.push('save'), Result.ok()),
    } as never;
    const provider = {
      createPayment: async (request: { amount: number; reference: string; idempotencyKey: string }) => (
        steps.push(`provider ${request.idempotencyKey} ${request.amount}`),
        Result.ok({
          id: 'pay_1',
          amount: request.amount,
          currency: 'EUR',
          reference: request.reference,
          status: 'requires_payment',
          payUrl: 'https://provider.test/pay/pay_1',
        })
      ),
    } as never;
    const unitOfWork = new (class extends InMemoryUnitOfWork {
      override async beginTransaction(): Promise<void> {
        steps.push('begin');
        return super.beginTransaction();
      }
    })([]);
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const handler = new PayBookingCommandHandler(
      payments,
      provider,
      wiring.approvals,
      () => NOW,
      wiring.totals,
      noTesters,
    );
    const pay = () =>
      handler.handle(
        bus.publish(
          PayBookingCommandEvent.set({ bookingId: 'booking-1' }),
          new ExecutionContext({
            traceId: 'trace',
            auth: { subjectId: 'traveller-1', role: Role.USER },
            eventBus: bus,
            unitOfWork,
          }),
        ),
      );
    return { steps, pay };
  }

  it('asks the provider before the transaction opens, and starts the payment with its answer in the transaction', async () => {
    const { steps, pay } = recorded(12000);

    const paid = await pay();

    expect(paid.status).toBe(OperationStatus.SUCCESS);
    expect(steps.map(step => step.replace(/^provider payment:.*:1 /, 'provider payment:<id>:1 '))).toEqual([
      'provider payment:<id>:1 12000',
      'begin',
      'save',
    ]);
  });

  it('decides again in the transaction: a payment started meanwhile is answered as it is, and the answer asked before is not used', async () => {
    const { steps, pay } = recorded(12000, payment =>
      payment.start({
        id: 'pay_other',
        amount: 12000,
        reference: 'booking-1',
        status: 'requires_payment',
        payUrl: 'https://provider.test/pay/pay_other',
      }),
    );

    const paid = await pay();

    expect(paid.status).toBe(OperationStatus.SUCCESS);
    expect(paid.result?.data).toEqual({ paymentId: 'pay_other', payUrl: 'https://provider.test/pay/pay_other' });
    expect(steps.filter(step => step === 'save')).toEqual([]);
  });
});
