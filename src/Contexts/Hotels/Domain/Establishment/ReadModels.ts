import { EstablishmentStatus, ReceptionHours } from './DTOs';

/** A point of the map, in degrees, as a reader reads it. */
export interface LocationView {
  latitude: number;
  longitude: number;
}

/** A room type as its establishment's page lists it: what it is, its price, and how many units it has. */
export interface RoomTypeSummaryView {
  id: string;
  name: string;
  description: string;
  capacity: number;
  nightlyPrice: number;
  currency: string;
  units: number;
}

/** An establishment as it is read: what it says of itself, where it is, its status, and its room types in the order they were added. */
export interface EstablishmentView {
  id: string;
  organisationId: string;
  name: string;
  description: string;
  address: string;
  receptionHours: ReceptionHours | null;
  city: string;
  country: string;
  currency: string;
  /** Where it is on the map; null until it is placed. */
  location: LocationView | null;
  status: EstablishmentStatus;
  roomTypes: RoomTypeSummaryView[];
}

/** A room type as it is read on its own: its establishment, what it is, its price, and the listing ids of its units, in their order. */
export interface RoomTypeView {
  id: string;
  establishmentId: string;
  establishmentName: string;
  organisationId: string;
  establishmentStatus: EstablishmentStatus;
  city: string;
  country: string;
  /** Where its establishment is on the map, every unit with it; null until it is placed. */
  location: LocationView | null;
  name: string;
  description: string;
  capacity: number;
  nightlyPrice: number;
  currency: string;
  unitIds: string[];
}

/**
 * A room type as a search finds it: its establishment, what it is, its price, how many of its units are free on every night asked
 * for, and the cover photo of its first unit that has one (null when none has).
 */
export interface RoomTypeSearchView {
  id: string;
  establishmentId: string;
  establishmentName: string;
  city: string;
  country: string;
  /** Where its establishment is on the map; null until it is placed, and then never in an area searched. */
  location: LocationView | null;
  name: string;
  description: string;
  capacity: number;
  nightlyPrice: number;
  currency: string;
  freeUnits: number;
  coverPhotoUrl: string | null;
}
