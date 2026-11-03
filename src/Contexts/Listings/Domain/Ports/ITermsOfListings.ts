import { BookingMode } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { CancellationPolicy } from '@Contexts/Listings/Domain/Listing/CancellationPolicy';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { NightPrice } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * A listing as another context reads its terms: who hosts it, where it is in its life, what a stay at it costs and
 * under which conditions (its prices, fees, tourist tax and cancellation policy), the shortest and the longest
 * stay it takes, and the house rules a guest accepts (ADR 15). Whatever its state, a draft included, so that its host can keep a calendar before publishing.
 */
export interface TermsOfListing {
  id: string;
  hostId: string;
  /** The organisation the listing is in, or null: a member of it reads and decides on the listing's terms as its host would (ADR 28). */
  organisationId: string | null;
  status: ListingStatus;
  capacity: number;
  nightlyPrice: number;
  /** The price of each night asked for, in the order asked: its season's, or the nightly price (ADR 19). */
  nightPrices: NightPrice[];
  cleaningFee: number;
  cancellationPolicy: CancellationPolicy;
  touristTax: number;
  /** The city the listing is in, as its host states it: the city its tourist tax is collected for (feature 38). */
  city: string;
  minNights: number;
  maxNights: number;
  houseRules: HouseRulesFields;
  /** Whether a booking is confirmed at once, or waits for the host's decision (ADR 8). */
  bookingMode: BookingMode;
  /** The weekly and the monthly discount, in whole percentages: a quote takes off the nights of a longer stay (ADR 20). */
  discounts: DiscountsFields;
  /** How soon and how far ahead a stay may start, in days: a quote refuses a stay outside it (ADR 21). */
  bookingWindow: BookingWindowFields;
  /** The days a stay may start on and end on: a quote refuses a stay on any other day (ADR 22). */
  arrivalDays: ArrivalDaysFields;
}

/**
 * The terms of a listing, as Booking reads them: a read port of Listings' own, in its Domain. The asking context
 * translates the answer through a port it owns (ListingTerms, ADR 4, ADR 5 and ADR 6).
 */
export interface ITermsOfListings {
  /**
   * The terms of the listing with this id, or null when none has it, with the price of each of these nights. Who may see
   * it is the asking context's rule.
   */
  findTerms(id: string, nights?: string[]): Promise<TermsOfListing | null>;

  /**
   * The terms of every listing the host has, whatever its state, in id order, with no night prices: a host's dashboard asks
   * them one listing at a time for the nights it needs. Who may see them is the asking context's rule.
   */
  findOfHost(hostId: string): Promise<TermsOfListing[]>;
}
