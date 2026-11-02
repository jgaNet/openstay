import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DeclarePaidDirectlyCommandEvent } from '@Contexts/Payments/Application/Commands/DeclarePaidDirectly/DeclarePaidDirectlyCommandEvent';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { NotTheHostOfBooking } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

/**
 * The host of the listing, or a manager of its organisation, declares a booking's due payment paid directly (docs/adr/0038-direct-payment-declared-by-the-host.md).
 * Anyone else who sees the booking is refused as not the host; anyone who does not is told the booking does not exist. The payment
 * decides whether it may be declared (`declareDirectly`): only one that is due, and never verified. The save is checked on the version,
 * so two declarations at once make one.
 */
export class DeclarePaidDirectlyCommandHandler extends CommandHandler<DeclarePaidDirectlyCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly listingActors: IListingActors,
  ) {
    super();
  }

  async execute(event: DeclarePaidDirectlyCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const accountId = caller.data.value;
    const bookingId = event.payload.id;
    const payment = await this.payments.findByBooking(bookingId);
    if (!payment) return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));

    const standing = await this.listingActors.standingOn(payment.listingId, accountId);
    if (standing !== 'host' && standing !== 'manager') {
      const sees = standing === 'viewer' || payment.isTravellerOf(accountId);
      if (sees) return Result.fail(new NotTheHostOfBooking({ bookingId }));
      return Result.fail(new NotFoundException('Payments', 'Booking not found', { id: bookingId }));
    }

    const declared = payment.declareDirectly();
    if (declared.isFailure()) return declared;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(payment, context);
    return Result.ok();
  }
}
