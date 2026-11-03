import { ITravellerBookings } from '@Contexts/Accounts/Application/Ports/ITravellerBookings';
import {
  TravellerBooking,
  TravellerBookingCondition,
  TravellerHold,
  TravellerQuote,
} from '@Contexts/Accounts/Application/ReadModel/TravellerExport';
import {
  ITravellerBookingQueries,
  TravellerBookingRecord,
  TravellerBookingVersionRecord,
} from '@Contexts/Booking/Domain/Booking/Ports/ITravellerBookingQueries';

/**
 * Answers the export's TravellerBookings port from Booking's read side, in the export's own words: Booking's records are
 * copied field by field, so no Booking type reaches Accounts' Application layer (docs/adr/0050-the-traveller-export.md).
 */
export class BookingTravellerBookings implements ITravellerBookings {
  constructor(private readonly booking: ITravellerBookingQueries) {}

  async bookingsOf(accountId: string): Promise<TravellerBooking[]> {
    return (await this.booking.bookingsOf(accountId)).map(toBooking);
  }

  async quotesOf(accountId: string): Promise<TravellerQuote[]> {
    return (await this.booking.quotesOf(accountId)).map(quote => ({ ...quote }));
  }

  async holdsOf(accountId: string): Promise<TravellerHold[]> {
    return (await this.booking.holdsOf(accountId)).map(hold => ({ ...hold }));
  }
}

function toBooking(record: TravellerBookingRecord): TravellerBooking {
  return {
    id: record.id,
    listingId: record.listingId,
    checkIn: record.checkIn,
    checkOut: record.checkOut,
    guests: record.guests,
    total: record.total,
    status: record.status,
    cancellationPolicy: record.cancellationPolicy,
    history: record.history.map(step => ({ status: step.status, by: step.by, at: step.at })),
    conditions: record.conditions.map(toCondition),
  };
}

function toCondition(version: TravellerBookingVersionRecord): TravellerBookingCondition {
  return {
    version: version.version,
    since: version.since,
    by: version.by,
    checkIn: version.checkIn,
    checkOut: version.checkOut,
    guests: version.guests,
    total: version.total,
    cancellationPolicy: version.cancellationPolicy,
    lines: version.lines.map(line => ({ label: line.label, for: line.for, amount: line.amount })),
    houseRules: {
      pets: version.houseRules.pets,
      smoking: version.houseRules.smoking,
      events: version.houseRules.events,
      checkInFrom: version.houseRules.checkInFrom,
      checkOutBefore: version.houseRules.checkOutBefore,
    },
  };
}
