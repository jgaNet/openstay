import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IPaymentRefunds } from '@Contexts/Payments/Application/Ports/IPaymentRefunds';
import { BookingRefund } from '@Contexts/Payments/Application/ReadModel/BookingRefund';

/**
 * The refunds of a booking, oldest first, for its traveller and for whoever may read the booking's listing: its host, or a member of its
 * organisation whatever the member's permission (ADR 36). Anyone else is told it is not found, as a booking's readers are (ADR 7).
 */
export class GetBookingRefundsQueryHandler extends QueryHandler<IPaymentRefunds, string, IResult<BookingRefund[]>> {
  constructor(
    refunds: IPaymentRefunds,
    private listingActors: IListingActors,
  ) {
    super(refunds);
  }

  async execute(bookingId: string, context: ExecutionContext): Promise<IResult<BookingRefund[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const found = await this.queries.refundsOf(bookingId);
    const role =
      found && found.listingId !== null
        ? await this.listingActors.roleOn({ listingId: found.listingId, accountId: who })
        : null;
    if (!found || (found.payerId !== who && role === null)) {
      return Result.fail(new NotFoundException('Payments', 'No payment is owed for this booking'));
    }
    return Result.ok(found.refunds);
  }
}
