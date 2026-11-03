import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IPayments } from '@Contexts/Payments/Application/Ports/IPayments';

/**
 * A host, or a manager of the listing's organisation, declares a booking's total paid directly (feature 36). The listing's role is asked of
 * Listings through a port; the payment decides the rest: only a payment still due may be declared, and it then reads `declared`, never
 * verified. A traveller who paid through OpenStay is not the host and is refused. Answers nothing: the declaration is the operation's outcome.
 */
export class DeclarePaidDirectlyCommandHandler extends CommandHandler<DeclarePaidDirectlyCommandEvent> {
  constructor(
    private payments: IPayments,
    private listingActors: IListingActors,
  ) {
    super();
  }

  async execute({ payload }: DeclarePaidDirectlyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const payment = await this.payments.loadForBooking(payload.bookingId);
    const role =
      payment && payment.listingId !== null
        ? await this.listingActors.roleOn({ listingId: payment.listingId, accountId: who })
        : null;
    // A stranger is told there is no payment, as a payer or a viewer of the listing is not told of one they may not declare.
    if (!payment || (payment.payerId !== who && role === null)) {
      return Result.fail(new NotFoundException('Payments', 'No payment is owed for this booking'));
    }
    if (role !== 'host' && role !== 'manager') {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, declares a booking paid',
        ),
      );
    }

    const declared = payment.declareDirectly({ by: who });
    if (declared.isFailure()) return declared;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(payment, context);

    return Result.ok();
  }
}
