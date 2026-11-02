import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PayBookingCommandEvent } from '@Contexts/Payments/Application/Commands/PayBooking/PayBookingCommandEvent';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import {
  BookingAlreadyPaid,
  BookingLapsed,
  PaymentDeclaredDirectly,
} from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * What the traveller goes to pay: the provider's id for the payment, and the url where it is paid. `actionUrl` is the url
 * where the traveller acts, while the provider waits for that action (strong authentication); otherwise it is null.
 */
export interface PaymentStarted {
  paymentId: string;
  payUrl: string;
  actionUrl: string | null;
}

/**
 * The booking's traveller pays it. Only the traveller sees a booking's payment to pay, so anyone else is told the booking
 * does not exist. A payment under way, or waiting for the traveller's action, is given back as it is, so asking again never
 * makes a second one; a paid booking is refused, and so is one that lapsed. Otherwise the provider is asked for a payment of the total, with the
 * booking as the reference, and the idempotency key names the payment's version, so that two asks at once get the one
 * payment, and a new attempt after a failed one gets a new payment. A payment the host declared paid is refused before the
 * provider is asked: it is not paid through the provider.
 */
export class PayBookingCommandHandler extends CommandHandler<PayBookingCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(event: PayBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const bookingId = event.payload.id;
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment || !payment.isTravellerOf(caller.data.value)) {
      return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));
    }
    if (payment.isPaid()) return Result.fail(new BookingAlreadyPaid({ bookingId }));
    if (payment.isLapsed()) return Result.fail(new BookingLapsed({ bookingId }));
    if (payment.isDeclared()) return Result.fail(new PaymentDeclaredDirectly({ bookingId }));

    const underWay = payment.underWay();
    if (underWay) return Result.ok(underWay);

    const started = await this.provider.startPayment({
      amount: payment.amount,
      reference: bookingId,
      idempotencyKey: `payment:${payment.id.value}:${payment.version}`,
    });
    if (started.isFailure()) return started;

    const begun = payment.start(started.data);
    if (begun.isFailure()) return begun;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    const result: PaymentStarted = {
      paymentId: started.data.providerPaymentId,
      payUrl: started.data.payUrl,
      actionUrl: null,
    };
    return Result.ok(result);
  }
}
