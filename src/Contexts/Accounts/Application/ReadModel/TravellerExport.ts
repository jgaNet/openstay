import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';

/** A line of a booking's price, as the export shows it. */
export interface TravellerLine {
  label: string;
  for: string;
  amount: number;
}

/** The house rules a booking was accepted under, as the export shows them. */
export interface TravellerHouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** One change of a booking's state: the status it moved to, who made it (null for nobody), and when. */
export interface TravellerBookingStep {
  status: string;
  by: string | null;
  at: string;
}

/** One version of the conditions a booking was under, numbered from 1, with the account that brought it in. */
export interface TravellerBookingCondition {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  cancellationPolicy: string;
  lines: TravellerLine[];
  houseRules: TravellerHouseRules;
}

/** A booking of the traveller, with its history (oldest first) and its conditions (oldest version first). */
export interface TravellerBooking {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  status: string;
  cancellationPolicy: string;
  history: TravellerBookingStep[];
  conditions: TravellerBookingCondition[];
}

/** A quote the traveller was given, and whether it is still valid. */
export interface TravellerQuote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}

/** A hold the traveller has running, and the moment it runs out. */
export interface TravellerHold {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

/** A listing the traveller saved, as it is now. */
export interface TravellerFavourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: string;
}

/** A receipt of the traveller's money movement. */
export interface TravellerReceipt {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}

/** Everything OpenStay holds about one traveller, as the traveller may ask for it (docs/adr/0050-the-traveller-export.md). */
export interface TravellerExport {
  account: AccountView;
  bookings: TravellerBooking[];
  quotes: TravellerQuote[];
  holds: TravellerHold[];
  favourites: TravellerFavourite[];
  receipts: TravellerReceipt[];
}
