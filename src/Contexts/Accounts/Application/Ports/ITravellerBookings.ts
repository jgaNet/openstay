import {
  TravellerBooking,
  TravellerHold,
  TravellerQuote,
} from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/**
 * What the export reads of an account's bookings, quotes and holds, asked of Booking through a port Accounts owns. The
 * adapter over Booking's read side sits in Accounts' Infrastructure (docs/adr/0050-the-traveller-export.md).
 */
export interface ITravellerBookings {
  /** The bookings this account made, each with its history and its conditions. */
  bookingsOf(accountId: string): Promise<TravellerBooking[]>;
  /** The quotes this account was given. */
  quotesOf(accountId: string): Promise<TravellerQuote[]>;
  /** The holds this account has running. */
  holdsOf(accountId: string): Promise<TravellerHold[]>;
}
