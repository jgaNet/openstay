import { describe, expect, it, jest } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { ApplyProviderPaymentEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderPaymentEvent/ApplyProviderPaymentEventCommandHandler';
import { ApplyProviderPaymentEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderPaymentEvent/ApplyProviderPaymentEventEventCommandEvent';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { Payment, PaymentStatus } from '@Contexts/Payments/Domain/Payment/Payment';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/** A payment under way with the provider, as a stored one is read. */
const underWay = () =>
  Payment.fromSnapshot({
    id: 'a1e6f0c4-8f5d-4b8e-9d7a-2c1f3e4b5a60',
    bookingId: 'booking-1',
    listingId: 'listing-1',
    hostId: 'host-1',
    checkIn: '2030-01-01',
    city: 'Lisbon',
    touristTax: 0,
    travellerId: 'traveller-1',
    amount: 20000,
    status: PaymentStatus.PENDING,
    providerPaymentId: 'pay_1',
    payUrl: 'https://provider.test/pay/pay_1',
    actionUrl: null,
    fee: 0,
    dispute: null,
    refunds: [],
    version: 1,
  });

/** A webhook as the controller hands it over: its event id, its type and its data. */
const word = (eventId: string, type: string, data: Record<string, unknown>) =>
  ApplyProviderPaymentEventEventCommandEvent.set({ id: eventId, type, created: 1, data });

describe('ApplyProviderPaymentEventCommandHandler', () => {
  const setup = (payment: Payment | undefined) => {
    const saved: Payment[] = [];
    const payments: IPaymentRepository = {
      findByBooking: jest.fn(async () => undefined),
      findByProviderPayment: jest.fn(async () => payment),
      findRefundsOwed: jest.fn(async () => []),
      findPaidCheckedInBy: jest.fn(async () => []),
      save: jest.fn(async (p: Payment) => {
        saved.push(p);
        return Result.ok();
      }),
    };
    const heard = new Set<string>();
    const events: IProviderEvents = {
      recordOnce: jest.fn(async (eventId: string) => {
        if (heard.has(eventId)) return false;
        heard.add(eventId);
        return true;
      }),
    };
    const handler = new ApplyProviderPaymentEventCommandHandler(payments, events);
    const context = new ExecutionContext({ traceId: 'trace', eventBus: { publish: jest.fn() } as never, auth: {} });
    return { handler, context, saved, events, payments };
  };

  it('applies a word once: the same event id delivered again is answered with no change and nothing saved', async () => {
    const payment = underWay();
    const { handler, context, saved, events } = setup(payment);
    const asked = word('evt_asked_1', 'payment.requires_action', {
      id: 'pay_1',
      status: 'requires_action',
      actionUrl: 'https://bank.test/authenticate',
    });

    expect((await handler.execute(asked, context)).isFailure()).toBe(false);
    expect((await handler.execute(asked, context)).isFailure()).toBe(false);

    expect(events.recordOnce).toHaveBeenCalledTimes(2);
    expect(saved).toHaveLength(1);
    expect(payment.toSnapshot()).toMatchObject({
      status: 'requires_action',
      actionUrl: 'https://bank.test/authenticate',
    });
  });

  it('a different event that says the same thing is applied: each id is one event', async () => {
    const payment = underWay();
    const { handler, context, saved } = setup(payment);
    const asked = (eventId: string) =>
      word(eventId, 'payment.requires_action', {
        id: 'pay_1',
        status: 'requires_action',
        actionUrl: 'https://bank.test/a',
      });

    await handler.execute(asked('evt_one'), context);
    await handler.execute(asked('evt_two'), context);

    expect(saved).toHaveLength(2);
  });

  it('a payment nobody knows records nothing, so a later delivery can still be applied', async () => {
    const { handler, context, events, saved } = setup(undefined);

    await handler.execute(
      word('evt_unknown', 'payment.succeeded', { id: 'pay_9', status: 'succeeded', fee: 1 }),
      context,
    );

    expect(events.recordOnce).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });

  it('a word without an event id is ignored: a delivery of it cannot be told apart from its repeat', async () => {
    const { handler, context, events, saved } = setup(underWay());

    const result = await handler.execute(
      ApplyProviderPaymentEventEventCommandEvent.set({
        id: undefined,
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', status: 'succeeded', fee: 317 },
      }),
      context,
    );

    expect(result.isFailure()).toBe(false);
    expect(events.recordOnce).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });
});
