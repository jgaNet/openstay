import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { NightsNotHeld } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { digestOfCancellation, refundableNow } from '@Contexts/Booking/Domain/Booking/CancellationDigest';

import { AcceptBookingRequestCommandEvent } from './AcceptBookingRequestCommandEvent';

/**
 * Accepts a request for the host of its listing, or for a manager of the organisation it is in: the booking is confirmed
 * and its nights are kept for good. The booking and the calendar are saved in one transaction, and a request whose time
 * has passed is refused, its nights free.
 *
 * An acceptance asked for with an approval (ADR 100) uses it before its transaction, for this operation and the booking's digest as
 * the host reads it now — the request, its dates, its total, its policy, and what cancelling it would refund for the host — and
 * gives it back when the acceptance is then refused.
 */
export class AcceptBookingRequestCommandHandler extends CommandHandler<AcceptBookingRequestCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
    private readonly paymentTtlSeconds: number,
    private readonly nightCaps: ICityNightCaps,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<AcceptBookingRequestCommandEvent>,
  ): Promise<IOperation<AcceptBookingRequestCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const booking = await this.bookings.findById(payload.bookingId);
    let digest = '';
    if (booking) {
      const snapshot = booking.toSnapshot();
      digest = digestOfCancellation({
        bookingId: snapshot.id,
        status: snapshot.status,
        checkIn: snapshot.checkIn,
        checkOut: snapshot.checkOut,
        lines: snapshot.lines,
        currency: snapshot.currency,
        cancellationPolicy: snapshot.cancellationPolicy,
        refundable: refundableNow({
          status: snapshot.status,
          by: 'host',
          cancellationPolicy: snapshot.cancellationPolicy,
          checkIn: snapshot.checkIn,
          lines: snapshot.lines,
          at: this.clock(),
        }),
      });
    }
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'AcceptBookingRequest',
      { id: payload.bookingId, arguments: {} },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const accepted = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, accepted, this.clock());
    return accepted;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: AcceptBookingRequestCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: AcceptBookingRequestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));

    const listing = await this.listings.findById(booking.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const at = this.clock();
    const accepted = booking.accept(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      at,
      this.paymentTtlSeconds,
    );
    if (accepted.isFailure()) return accepted;

    const calendar = await this.calendars.findByListing(booking.listingId);
    if (!calendar) return Result.fail(new NightsNotHeld());
    // The nights a request holds are confirmed now: they may not pass the city's cap for a year (feature 93).
    const nightCap = await this.nightCaps.findNightCap(listing.city);
    const kept = calendar.keep(new Id(booking.id), at, nightCap);
    if (kept.isFailure()) return kept;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking, context);
    return Result.ok();
  }
}
