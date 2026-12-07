import { EstablishmentTranslation, RoomTypeTranslation, readIn } from '@Contexts/Hotels/Domain/Translations';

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
  /** The language `name` and `description` are in: the reader's best match (ADR 126); null when the type's own is not known. */
  language: string | null;
  /** The type's name and description in its languages other than its own, in the order they were first written. */
  translations: RoomTypeTranslation[];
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
  /** The language `description` is in: the reader's best match (ADR 126); null when the establishment's own is not known. */
  language: string | null;
  /** Its description in its languages other than its own, in the order they were first written. */
  translations: EstablishmentTranslation[];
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
  /** The language `name` and `description` are in: the reader's best match (ADR 126); null when the type's own is not known. */
  language: string | null;
  /** The type's name and description in its languages other than its own, in the order they were first written. */
  translations: RoomTypeTranslation[];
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
  /** The language `name` and `description` are in: the reader's best match (ADR 126); null when the type's own is not known. */
  language: string | null;
}

/** A room type's view with its name and description in the language the reader's `Accept-Language` matches best (ADR 126). */
export function roomTypeIn<
  V extends { language: string | null; name: string; description: string; translations: RoomTypeTranslation[] },
>(view: V, acceptLanguage: string | null | undefined): V {
  const chosen = readIn<{ name: string; description: string }>(
    acceptLanguage,
    { language: view.language, name: view.name, description: view.description },
    view.translations,
  );
  return { ...view, language: chosen.language, name: chosen.name, description: chosen.description };
}

/** An establishment's view with its description, and its room types', in the language the reader matches best (ADR 126). */
export function establishmentIn(view: EstablishmentView, acceptLanguage: string | null | undefined): EstablishmentView {
  const chosen = readIn<{ description: string }>(
    acceptLanguage,
    { language: view.language, description: view.description },
    view.translations,
  );
  return {
    ...view,
    language: chosen.language,
    description: chosen.description,
    roomTypes: view.roomTypes.map(type => roomTypeIn(type, acceptLanguage)),
  };
}
