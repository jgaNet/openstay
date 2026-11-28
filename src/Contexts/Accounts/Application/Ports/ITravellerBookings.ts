/** What a stay was booked with, as the traveller's export says it: a line of the price, a night of the stay, the house rules. */
export interface ExportedLine {
  label: string;
  for: 'host' | 'external' | 'platform';
  amount: number;
}

export interface ExportedNight {
  date: string;
  price: number;
}

export interface ExportedHouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** One version of the conditions a booking was under, oldest first, as it was brought. */
export interface ExportedConditions {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: ExportedLine[];
  nightlyPrices: ExportedNight[];
  total: number;
  cancellationPolicy: string;
  houseRules: ExportedHouseRules;
}

/** One change of a booking's state, oldest first: where it became, who made it (null for nobody) and when. */
export interface ExportedHistoryEntry {
  status: string;
  by: string | null;
  at: string;
}

/**
 * A booking of the traveller, with its history and its conditions. The host's contact is there only when the booking
 * itself shows it (ADR 51); no other traveller's data is in it.
 */
export interface ExportedBooking {
  id: string;
  listingId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: ExportedLine[];
  nightlyPrices: ExportedNight[];
  total: number;
  cancellationPolicy: string;
  houseRules: ExportedHouseRules;
  status: string;
  expiresAt?: string;
  cancellation?: { by: string; at: string; refundable: number };
  refund?: { amount: number; status: string };
  contact?: { email: string };
  history: ExportedHistoryEntry[];
  conditions: ExportedConditions[];
}

/** A quote given to the traveller, as it was given. */
export interface ExportedQuote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: ExportedLine[];
  nightlyPrices: ExportedNight[];
  total: number;
  cancellationPolicy: string;
  houseRules: ExportedHouseRules;
  validUntil: string;
  code: string | null;
}

/** A hold the traveller has still running. */
export interface ExportedHold {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

/**
 * What Booking holds about a traveller: their bookings (the most recently made first, each with its history and
 * conditions), their quotes (the most recently given first) and the holds still running. A fact of Booking, asked by
 * Accounts through a port Accounts owns, and answered by an adapter over Booking's read models. Nobody else's is read.
 */
export interface ITravellerBookings {
  bookingsOf(travellerId: string): Promise<ExportedBooking[]>;
  quotesOf(travellerId: string): Promise<ExportedQuote[]>;
  holdsOf(travellerId: string, at: Date): Promise<ExportedHold[]>;
}
