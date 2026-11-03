import { AccountReadModel } from '@Contexts/Accounts/Application/ReadModel/AccountReadModel';

/** One euro amount of a quote, in cents, and whom it is for. */
export interface TravellerLine {
  label: string;
  for: string;
  amount: number;
}

/** The house rules a stay accepted, as the booking or quote kept them. */
export interface TravellerHouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** The price of one night of a stay, before any discount. */
export interface TravellerNight {
  date: string;
  price: number;
}

/** One change of a booking's state: the status it changed to, who made it (null when nobody did) and when. */
export interface TravellerBookingChange {
  status: string;
  by: string | null;
  at: string;
}

/** One version of the conditions a booking was under. */
export interface TravellerBookingConditions {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: TravellerLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: TravellerHouseRules;
}

/** A booking of the traveller, as it shows now, with its history and its conditions. */
export interface TravellerBooking {
  id: string;
  listingId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: TravellerLine[];
  total: number;
  nightlyPrices: TravellerNight[];
  cancellationPolicy: string;
  houseRules: TravellerHouseRules;
  status: string;
  expiresAt: string | null;
  paymentDueBy?: string;
  cancellation?: { by: string; at: string; refundable: number };
  refund?: { amount: number; status: string };
  history: TravellerBookingChange[];
  conditions: TravellerBookingConditions[];
}

/** A quote the traveller was given. */
export interface TravellerQuote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: TravellerLine[];
  total: number;
  nightlyPrices: TravellerNight[];
  cancellationPolicy: string;
  houseRules: TravellerHouseRules;
  validUntil: string;
  code: string | null;
}

/** A hold the traveller still has running. */
export interface TravellerHold {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

/** A saved listing, as its state said when the export was made. */
export interface TravellerFavourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: string;
}

/** A receipt of the traveller's money: a payment or a refund the provider confirmed. */
export interface TravellerReceipt {
  number: number;
  kind: 'payment' | 'refund';
  bookingId: string;
  amount: number;
  at: string;
}

/** Everything OpenStay holds about one traveller (feature 49): their account without its password, and what is theirs. */
export interface TravellerExport {
  account: AccountReadModel;
  bookings: TravellerBooking[];
  quotes: TravellerQuote[];
  holds: TravellerHold[];
  favourites: TravellerFavourite[];
  receipts: TravellerReceipt[];
}
