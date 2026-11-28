import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { TransferNotAwaitingHost } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { ContestTransferCommandEvent } from './ContestTransferCommandEvent';

/**
 * Contests the booking's direct transfer, for the host of its listing or a manager of the listing's organisation (feature 73),
 * while its proof waits for them (proof-sent or unconfirmed), with a reason of 1 to 500 characters. The payment is due again under its
 * original dueBy; the reaction to `TransferContested` tells Booking, which resumes the lapse.
 */
export class ContestTransferCommandHandler extends CommandHandler<ContestTransferCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ContestTransferCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new TransferNotAwaitingHost());

    const may =
      payment.listingId !== null && (await this.listingActors.managesListing(payment.listingId, by.data.value));
    if (!may) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the listing, or a manager of its organisation, confirms or contests a transfer',
        ),
      );
    }

    const decided = payment.contestTransfer(payload.reason, this.clock());
    if (decided.isFailure()) return decided;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
