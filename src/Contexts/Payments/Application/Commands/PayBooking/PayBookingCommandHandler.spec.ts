import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { PayBookingCommandEvent } from './PayBookingCommandEvent';
import { PayBookingCommandHandler } from './PayBookingCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');

const context = {
  auth: { subjectId: 'traveller-1', role: Role.USER },
  afterCommit: () => undefined,
  eventBus: { publish: () => undefined },
} as unknown as ExecutionContext;

function ports(total: number | null) {
  const payment = Payment.due({
    bookingId: 'booking-1',
    travellerId: 'traveller-1',
    listingId: 'listing-1',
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
    const handler = new PayBookingCommandHandler(payments, provider, approvals, () => NOW, totals);
    const result = await handler.execute(PayBookingCommandEvent.set({ bookingId: 'booking-1' }), context);
    expect(result.isSuccess()).toBe(true);
    expect(asked).toEqual([12000]);
  });

  it('refuses PaymentTotalChanged, and asks the provider for nothing, when a move left the payment behind', async () => {
    const { asked, payments, provider, approvals, totals } = ports(15000);
    const handler = new PayBookingCommandHandler(payments, provider, approvals, () => NOW, totals);
    const result = await handler.execute(PayBookingCommandEvent.set({ bookingId: 'booking-1' }), context);
    expect((result.error as { type?: string }).type).toBe('PaymentTotalChanged');
    expect(asked).toEqual([]);
  });
});
