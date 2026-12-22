import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';
import { settleApproval } from '@SharedKernel/Application/Approvals';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { digestOfArrival } from '@Contexts/Booking/Domain/Booking/ArrivalDigest';

import { ConfirmArrivalCommandEvent } from './ConfirmArrivalCommandEvent';

/**
 * Confirms the arrival of a paid stay for the traveller who made it, from its check-in day on, as the listing's time zone reads it.
 * The arrival is then settled, and Payments releases the host's payout of a card payment (ADR 118).
 */
export class ConfirmArrivalCommandHandler extends CommandHandler<ConfirmArrivalCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly listings: IListingTerms,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /**
   * Asked for with an approval (ADR 100), the decision uses it before its transaction, for this operation and the arrival's digest as
   * it stands now — a booking that moved in between is a mismatch — and gives it back when the decision is then refused.
   */
  override async handle(
    operation: IOperation<ConfirmArrivalCommandEvent>,
  ): Promise<IOperation<ConfirmArrivalCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const booking = await this.bookings.findById(payload.bookingId);
    const digest = booking
      ? digestOfArrival({
          bookingId: payload.bookingId,
          status: booking.toSnapshot().status,
          paid: booking.paid,
          arrival: booking.arrival?.how ?? null,
        })
      : '';
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'ConfirmArrival',
      { id: payload.bookingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const decided = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, decided, this.clock());
    return decided;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ConfirmArrivalCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ConfirmArrivalCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const arrival = await this.listings.arrivalOf(booking.listingId, booking.checkIn, booking.checkInFrom);
    if (!arrival) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const confirmed = booking.confirmArrival(by.data, this.clock(), arrival.dayStarts);
    if (confirmed.isFailure()) return confirmed;

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
