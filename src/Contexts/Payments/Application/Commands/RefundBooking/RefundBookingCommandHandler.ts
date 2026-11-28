import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { PaymentNotPaid } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { RefundBookingCommandEvent } from './RefundBookingCommandEvent';

/**
 * Refunds part of a paid booking for the host of its listing, or a manager of the listing's organisation (ADR 36). Who may is asked
 * of Listings through IListingActors when the command runs; the refund is decided on the payment as it is read now, so that the
 * second of two refunds made at once is decided on the first, and refused when together they would be more than was paid. The
 * refund is owed, and the sweep asks the provider for it. The operation answers the refund's id.
 */
export class RefundBookingCommandHandler extends CommandHandler<RefundBookingCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
  ) {
    super();
  }

  async execute({ payload }: RefundBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotPaid());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, refunds a booking',
        ),
      );
    }

    const refund = payment.refundByHost({ amount: payload.amount, reason: payload.reason, by: by.data.value });
    if (refund.isFailure()) return refund;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok({ id: refund.data.id });
  }
}
