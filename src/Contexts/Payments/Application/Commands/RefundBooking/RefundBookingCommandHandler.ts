import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { RefundBookingCommandEvent } from '@Contexts/Payments/Application/Commands/RefundBooking/RefundBookingCommandEvent';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * A host, or a manager of the listing's organisation, refunds part of a paid booking (ADR 36). The listing's role is asked of Listings
 * through a port; the payment decides the rest, and refuses a refund that would make the refunds more than what was paid. A version
 * conflict re-reads and re-decides, so of two refunds made at the same moment, only what still fits is owed. Answers the refund's id.
 */
export class RefundBookingCommandHandler extends CommandHandler<RefundBookingCommandEvent> {
  constructor(
    private payments: IPayments,
    private listingActors: IListingActors,
  ) {
    super();
  }

  async execute({ payload }: RefundBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const payment = await this.payments.loadForBooking(payload.bookingId);
    const role =
      payment && payment.listingId !== null
        ? await this.listingActors.roleOn({ listingId: payment.listingId, accountId: who })
        : null;
    // A stranger is told there is no payment, as a payer or a viewer of the listing is not told of one they may not refund.
    if (!payment || (payment.payerId !== who && role === null)) {
      return Result.fail(new NotFoundException('Payments', 'No payment is owed for this booking'));
    }
    if (role !== 'host' && role !== 'manager') {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, refunds a booking',
        ),
      );
    }

    const refunded = payment.refundByHost({ by: who, amount: payload.amount, reason: payload.reason });
    if (refunded.isFailure()) return refunded;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);

    return Result.ok({ id: refunded.data });
  }
}
