import { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { HistoryStatus } from '@Contexts/Booking/Domain/Booking/BookingHistory';
import { BookingStatus } from '@Contexts/Booking/Domain/Booking/BookingStatus';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/** One change of a booking's state: the status it moved to, who made it (null for nobody), and when. */
export interface TravellerBookingStepRecord {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/** One version of the conditions a booking was under, numbered from 1, with the account that brought it in. */
export interface TravellerBookingVersionRecord {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  cancellationPolicy: string;
  lines: BookingLine[];
  houseRules: HouseRules;
}

/** A booking of a traveller, with its history (oldest first) and its conditions (oldest version first). */
export interface TravellerBookingRecord {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  status: BookingStatus;
  cancellationPolicy: string;
  history: TravellerBookingStepRecord[];
  conditions: TravellerBookingVersionRecord[];
}

/** A quote a traveller was given, with whether it is still valid. */
export interface TravellerQuoteRecord {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}

/** A hold a traveller has running, and the moment it runs out. */
export interface TravellerHoldRecord {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

/**
 * What Booking tells of one traveller's own bookings, quotes and holds, for that traveller's export. It lives in Booking's
 * Domain so that Accounts, which assembles the export, can import it; its adapter sits in Accounts' Infrastructure, and
 * the one that answers it sits in Booking's Infrastructure (docs/adr/0050-the-traveller-export.md). Read models only.
 */
export interface ITravellerBookingQueries {
  /** The bookings a traveller made, the most recently made first, each with its history and its conditions. */
  bookingsOf(travellerId: string): Promise<TravellerBookingRecord[]>;
  /** The quotes a traveller was given, the most recently given first. */
  quotesOf(travellerId: string): Promise<TravellerQuoteRecord[]>;
  /** The holds a traveller has running as of now. The one that runs out soonest comes first. */
  holdsOf(travellerId: string): Promise<TravellerHoldRecord[]>;
}
