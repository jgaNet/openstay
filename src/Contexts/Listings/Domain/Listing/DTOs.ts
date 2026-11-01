import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { SeasonFields } from '@Contexts/Listings/Domain/Listing/Season';

/** The fields a host describes a listing with, as the request sent them: whether each is allowed is the value object's to say. */
export interface DescriptionFields {
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
}

/** What a listing is when it is stored: its fields as plain values, and the version it was read at. */
export interface ListingSnapshot extends DescriptionFields {
  id: string;
  hostId: string;
  status: ListingStatus;
  createdAt: string;
  firstPublishedAt: string | null;
  minNights: number;
  maxNights: number;
  touristTax: number;
  bookingMode: string;
  amenities: string[];
  houseRules: HouseRulesFields;
  /** The seasonal prices of the listing, in date order: non-overlapping ranges of nights, each with its own price. */
  seasons: SeasonFields[];
  /** The listing's place on the map, both coordinates or neither (null until its host places it). */
  latitude: number | null;
  longitude: number | null;
  version: number;
}
