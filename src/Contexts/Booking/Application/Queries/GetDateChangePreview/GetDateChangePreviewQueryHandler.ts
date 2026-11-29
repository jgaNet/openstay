import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { DateChange } from '@Contexts/Booking/Application/DateChange';
import { DateChangePreviewView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { digestOfDateChange } from '@Contexts/Booking/Domain/Booking/DateChangeDigest';

export type GetDateChangePreviewQuery = { bookingId: string; checkIn: unknown; checkOut: unknown };

/**
 * The intention of a change of dates, prepared for the traveller who made the booking before they ask the person's approval
 * (ADR 100): for a booking and the new check-in and check-out, the stay the booking would become — its nights, each at its
 * price, its lines and total — beside what the booking costs now and the difference, and the digest that binds an approval to it.
 * It is the command's own preparation, decided on by the same behaviours of the booking and the calendar in memory and saved
 * nowhere, so it refuses what the change would refuse, under the same names: a
 * booking that is not confirmed, a payment under way or paid, a stay the listing does not take, nights that are not free, a
 * city's cap passed; and anyone but the traveller who made the booking, as the change does. A booking that is not theirs or not
 * there is not found.
 */
export class GetDateChangePreviewQueryHandler extends QueryHandler<
  IBookingRepository,
  GetDateChangePreviewQuery,
  IResult<DateChangePreviewView>
> {
  constructor(
    bookings: IBookingRepository,
    private readonly dateChange: DateChange,
    private readonly clock: Clock,
  ) {
    super(bookings);
  }

  async execute(
    { bookingId, checkIn, checkOut }: GetDateChangePreviewQuery,
    context: ExecutionContext,
  ): Promise<IResult<DateChangePreviewView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const booking = await this.queries.findById(bookingId);
    if (!booking || booking.travellerId !== by.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const at = this.clock();
    const prepared = await this.dateChange.prepare({ booking, by: by.data, checkIn, checkOut, at });
    if (prepared.isFailure()) return Result.fail(prepared.error);
    const { stay, quote, calendar, paymentStarted, nightCap, binding } = prepared.data;

    // The booking and the calendar decide as they would for the command; what they become is dropped with them.
    const changed = booking.changeDates({
      by: by.data,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      lines: quote.lines,
      nightlyPrices: quote.nightlyPrices,
      paymentStarted,
      at,
    });
    if (changed.isFailure()) return Result.fail(changed.error);
    const taken = calendar.take(new Id(booking.id), stay.nightList, { at, nightCap });
    if (taken.isFailure()) return Result.fail(taken.error);

    const total = binding.newTotal;
    return Result.ok({
      bookingId,
      checkIn: binding.newCheckIn,
      checkOut: binding.newCheckOut,
      nights: stay.nights,
      lines: quote.lines,
      nightlyPrices: quote.nightlyPrices,
      total,
      currency: binding.currency,
      currentCheckIn: binding.checkIn,
      currentCheckOut: binding.checkOut,
      currentTotal: binding.total,
      difference: total - binding.total,
      digest: digestOfDateChange(binding),
    });
  }
}
