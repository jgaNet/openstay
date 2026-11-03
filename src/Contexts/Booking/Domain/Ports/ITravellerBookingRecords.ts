import { BookingStatus, Cancellation, HistoryStatus, Refund } from '@Contexts/Booking/Domain/Booking/Booking';
import { HouseRules, QuotedNight, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/** One change of a booking's state, as its traveller reads it (ADR 10): oldest first, with who made it and when. */
export interface TravellerBookingHistoryRecord {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/** One version of the conditions a booking was under (ADR 29): its number, when it began, who brought it, and what it said then. */
export interface TravellerBookingConditionsRecord {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/**
 * A booking of a traveller, as Accounts' export reads it: the stay, its lines, its total, its policy, its status as it shows at the
 * moment asked, and its history and conditions. Never a host's contact: a booking's list does not show one.
 */
export interface TravellerBookingRecord {
  id: string;
  listingId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  nightlyPrices: QuotedNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  status: BookingStatus;
  expiresAt: string | null;
  paymentDueBy?: string;
  cancellation?: Cancellation;
  refund?: Refund;
  history: TravellerBookingHistoryRecord[];
  conditions: TravellerBookingConditionsRecord[];
}

/** A quote a traveller was given (ADR 29): its stay, its lines, its total and until when it is valid. */
export interface TravellerQuoteRecord {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  nightlyPrices: QuotedNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  validUntil: string;
  code: string | null;
}

/** A hold a traveller has still running at the moment asked (ADR 24): its stay and the time it runs until. */
export interface TravellerHoldRecord {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

/**
 * Booking's answer to the other contexts about a traveller's own bookings, quotes and holds (ADR 53). Accounts asks it, through a port
 * of its own, to build a traveller's export; the read models are never handed out as aggregates, and each list is the traveller's alone.
 */
export interface ITravellerBookingRecords {
  /** The bookings a traveller made, most recently made first, each as it shows at `at`, with its history and conditions. */
  bookingsOf(travellerId: string, at: string): Promise<TravellerBookingRecord[]>;
  /** The quotes a traveller was given, most recently given first. */
  quotesOf(travellerId: string): Promise<TravellerQuoteRecord[]>;
  /** The holds a traveller still has running at `at`, most recently made first. */
  holdsOf(travellerId: string, at: string): Promise<TravellerHoldRecord[]>;
}
