import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfCancellation, refundableNow } from '@Contexts/Booking/Domain/Booking/CancellationDigest';

import { CancelBookingCommandEvent } from './CancelBookingCommandEvent';

/**
 * Cancels a confirmed booking for the traveller who made it, or for the host of its listing or a manager of the organisation
 * it is in. The booking decides what is refundable; its nights are freed in the same transaction, and only when a night was taken.
 * It is cancelled at Akoste's time, `clock` (request 57). A request still waiting for its host, cancelled by its traveller, is
 * withdrawn instead (the withdraw-a-request storm): the booking decides it, nothing is refundable, and the nights it held are freed
 * in the same transaction, as a cancellation frees them.
 *
 * A cancellation asked for with an approval (ADR 100) uses it before its transaction, as a booking does: the approval must be the
 * caller's, granted, still valid, never used, for this operation and for the booking's digest as it is now — the booking, its
 * status, its dates, its total, its policy and what cancelling it now refunds for this caller. A cancellation the command then
 * refuses gives the approval back.
 */
export class CancelBookingCommandHandler extends CommandHandler<CancelBookingCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<CancelBookingCommandEvent>,
  ): Promise<IOperation<CancelBookingCommandEvent>> {
    const approval = await this.approvalToUse(operation.event, operation.context);
    if (!approval) return super.handle(operation);

    const used = await this.approvals.use(
      approval.id,
      approval.accountId,
      operation.context.auth.clientId ?? null,
      'CancelBooking',
      { id: operation.event.payload.bookingId, arguments: {} },
      approval.digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const cancelled = await super.handle(operation);
    await settleApproval(this.approvals, approval.id, approval.accountId, cancelled, this.clock());
    return cancelled;
  }

  /**
   * The approval the command carries, with the digest of the booking as it is now for this caller; none when the command carries
   * none or the caller is not signed in. A booking that is not there is left to `execute()`: the approval is then used for a digest
   * nothing matches, and given back.
   */
  private async approvalToUse(
    { payload }: CancelBookingCommandEvent,
    context: ExecutionContext,
  ): Promise<{ id: string; accountId: string; digest: string } | null> {
    const accountId = context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return null;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return { id: payload.approvalId, accountId, digest: '' };
    const listing = await this.listings.findById(booking.listingId);
    const caller = await callerOf(listing?.organisationId ?? null, new Id(accountId), this.collaborators);
    const snapshot = booking.toSnapshot();
    const by = snapshot.travellerId === accountId ? 'traveller' : 'host';
    const at = this.clock();
    return {
      id: payload.approvalId,
      accountId,
      digest: digestOfCancellation({
        bookingId: snapshot.id,
        status: snapshot.status,
        checkIn: snapshot.checkIn,
        checkOut: snapshot.checkOut,
        lines: snapshot.lines,
        currency: snapshot.currency,
        cancellationPolicy: snapshot.cancellationPolicy,
        refundable: refundableNow({
          status: snapshot.status,
          by: caller.managesOrganisation || snapshot.hostId === accountId ? 'host' : by,
          cancellationPolicy: snapshot.cancellationPolicy,
          checkIn: snapshot.checkIn,
          lines: snapshot.lines,
          at,
        }),
      }),
    };
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: CancelBookingCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: CancelBookingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const listing = await this.listings.findById(booking.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const cancelled = booking.cancel(await callerOf(listing.organisationId, by.data, this.collaborators), this.clock());
    if (cancelled.isFailure()) return cancelled;

    const calendar = await this.calendars.findByListing(booking.listingId);
    const released = calendar ? calendar.release(new Id(booking.id), { kept: true }) : false;
    if (calendar && released) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
