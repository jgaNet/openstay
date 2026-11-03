import {
  TravellerBooking,
  TravellerHold,
  TravellerQuote,
} from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/**
 * A traveller's bookings, quotes and holds, as Booking says them: Accounts builds the export through this port, which an adapter answers
 * from Booking's read port (ADR 53). Each list is the traveller's own; `at` is the moment the statuses are read at.
 */
export interface ITravellerBookings {
  bookingsOf(accountId: string, at: string): Promise<TravellerBooking[]>;
  quotesOf(accountId: string): Promise<TravellerQuote[]>;
  holdsOf(accountId: string, at: string): Promise<TravellerHold[]>;
}
