import {
  BookingArrivalView,
  BookingConditionsView,
  BookingHistoryView,
  BookingView,
  MonthlyBookingSource,
} from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { BookingSourcesYear } from '@Contexts/Booking/Domain/Booking/BookingSourcesYear';

/** The bookings as read models, for the screens. Never an aggregate. Each list is the most recently made first. */
export interface IBookingQueries {
  /** The booking with this id, or null when there is none. Who may read it is the query's to decide. */
  findView(id: string): Promise<BookingView | null>;
  /** Where the arrival of the booking with this id stands, or null when there is none. Who may read it is the query's to decide. */
  findArrival(id: string): Promise<BookingArrivalView | null>;
  /** The history of the booking with this id, oldest first, or null when there is none. */
  findHistory(id: string): Promise<BookingHistoryView | null>;
  /** The conditions of the booking with this id, every version oldest first, or null when there is none. */
  findConditions(id: string): Promise<BookingConditionsView | null>;
  findByTraveller(travellerId: string): Promise<BookingView[]>;
  /** The ids of every account that made a booking, whatever its status since, each once (ADR 133). */
  findTravellerIds(): Promise<string[]>;
  findByListing(listingId: string): Promise<BookingView[]>;
  /**
   * The bookings of every listing the host has, in any status, whose stay shares a night with the range: from `from`,
   * up to the night before `to` (ADR 24). Ordered by check-in date, then by listing id, then by booking id, the same for
   * every caller; the caller keeps the statuses it shows.
   */
  findByHostInRange(hostId: string, from: string, to: string): Promise<BookingView[]>;
  /**
   * The requests of every listing the host has that wait for its answer, whatever their dates (the host-today storm): a request
   * past its time reads as expired, as every view reads it, and the caller leaves it out. Ordered by the moment each expires, then id.
   */
  findRequestedByHost(hostId: string): Promise<BookingView[]>;
  /**
   * Whether the account has a stay to come at `at`, as traveller or as host (ADR 52): a booking confirmed, or requested and
   * not yet expired, whose check-out is after the day of `at`. Accounts asks it before it closes the account.
   */
  hasStayToCome(accountId: string, at: Date): Promise<boolean>;
  /**
   * Whether a booking of the traveller for the listing has a payment `paid` or `declared`, whatever the booking's status now (ADR 55).
   * Messaging asks it before it shows contact details in a conversation.
   */
  hasPaidStay(travellerId: string, listingId: string): Promise<boolean>;
  /**
   * How many bookings were confirmed from `from` up to `to`, written as the history's times are (feature 82): a booking made confirmed at
   * once, or a request its host accepted, counted once whatever happened to it since. Transparency asks it for a month.
   */
  countConfirmedBetween(from: string, to: string): Promise<number>;
  /** How many bookings were made from `from` (included) to `to` (excluded), instants as ISO strings, whatever their status since (feature 99). */
  countMadeBetween(from: string, to: string): Promise<number>;
  /**
   * The stays whose check-in day falls from `from` up to `to`, both included, in any status, ordered by check-in day then by id
   * (feature 94). Each stay's nights are counted from its current dates, so a moved stay counts its new nights.
   */
  stayNightsCheckingInBetween(from: string, to: string): Promise<StayNightsView[]>;
  /**
   * Where the host's confirmed stays that check in in the year came from (the direct-channel storm): one entry per month and source
   * that has any, by month, then in the order of `BookingSource.ALL`, each with its bookings and the nights they hold, counted from
   * their current dates. The host's listings are the ones its bookings name it the host of, as `findByHostInRange` reads them.
   */
  findSourcesByMonth(hostId: string, year: BookingSourcesYear): Promise<MonthlyBookingSource[]>;
}

/** A stay as the yearly report on hosts reads it (feature 94, ADR 93): its listing, its host, its currency, its check-in and its nights. */
export interface StayNightsView {
  bookingId: string;
  listingId: string;
  hostId: string;
  /** The currency every amount of the booking is in, ISO 4217 (ADR 86). */
  currency: string;
  checkIn: string;
  nights: number;
}
