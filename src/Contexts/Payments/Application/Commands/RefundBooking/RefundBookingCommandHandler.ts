import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { NotTheHostOfBooking } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * A host, or a manager of the listing's organisation, refunds a booking. Anyone else who sees the booking (its traveller, a viewer of
 * the organisation) is refused as not the host; anyone who does not is told the booking does not exist. The refund is decided by the payment (`refundBooking`): it must be
 * paid, and it never takes the booking's refunds past what was paid. The refund is owed until the provider takes it, and its id
 * is answered (docs/adr/0034-host-refunds.md). A save on a stale version is retried by the base handler, which re-reads and decides
 * again, so the second of two refunds made at once is decided on the first one.
 */
export class RefundBookingCommandHandler extends CommandHandler<RefundBookingCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
  ) {
    super();
  }

  async execute(event: RefundBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const accountId = caller.data.value;
    const { id: bookingId, amount, reason } = event.payload;
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));

    const standing = await this.listingActors.standingOn(payment.listingId, accountId);
    if (standing !== 'host' && standing !== 'manager') {
      const sees = standing === 'viewer' || payment.isTravellerOf(accountId);
      if (sees) return Result.fail(new NotTheHostOfBooking({ bookingId }));
      return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));
    }

    const refunded = payment.refundBooking({ amount, reason, by: accountId });
    if (refunded.isFailure()) return refunded;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok({ id: refunded.data });
  }
}
