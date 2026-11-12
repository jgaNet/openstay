import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { TransferNotAwaitingHost } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { ConfirmTransferCommandEvent } from './ConfirmTransferCommandEvent';

/**
 * Confirms the booking's direct transfer, for the host of its listing or a manager of the listing's organisation (feature 73),
 * while its proof waits for them (proof-sent or unconfirmed). The payment is declared exactly as a host declares it (ADR 40): never
 * verified, never paid through the provider, no payout. The reaction to `PaymentDeclared` tells Booking, which stops the lapse.
 */
export class ConfirmTransferCommandHandler extends CommandHandler<ConfirmTransferCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ConfirmTransferCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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

    const decided = payment.confirmTransfer(this.clock());
    if (decided.isFailure()) return decided;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
