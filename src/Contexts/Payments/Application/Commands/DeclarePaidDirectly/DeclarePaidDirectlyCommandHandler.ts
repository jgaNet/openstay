import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { DeclarePaidDirectlyCommandEvent } from './DeclarePaidDirectlyCommandEvent';

/**
 * Declares the booking's payment paid directly, for the host of its listing or a manager of the listing's organisation (ADR 40). Who
 * may is asked of Listings through IListingActors when the command runs, as a host's refund is (ADR 36). The payment is declared, not
 * verified: the provider is never asked for it, and nothing is paid out of it. The reaction to `PaymentDeclared` tells Booking, which
 * stops the lapse.
 */
export class DeclarePaidDirectlyCommandHandler extends CommandHandler<DeclarePaidDirectlyCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
  ) {
    super();
  }

  async execute({ payload }: DeclarePaidDirectlyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, declares a booking paid',
        ),
      );
    }

    const declared = payment.declarePaid();
    if (declared.isFailure()) return declared;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
