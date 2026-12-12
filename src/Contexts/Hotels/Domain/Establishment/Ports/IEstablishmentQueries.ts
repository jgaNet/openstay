import { EstablishmentView, RoomTypeView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';
import { RoomTypeArea } from '@Contexts/Hotels/Domain/RoomTypeSearch';

/** Where a search of room types looks: a city (whatever its case), an area of the map (its edges inclusive), or both. */
export interface RoomTypePlace {
  city: string | null;
  area: RoomTypeArea | null;
}

/** What the readers of establishments and room types read. Never an aggregate. */
export interface IEstablishmentQueries {
  /** The establishment with its room types, in the order they were added; null when there is none. */
  findView(id: string): Promise<EstablishmentView | null>;
  /** The establishments of the organisations given, each with its room types, the most recently opened first. */
  findByOrganisations(organisationIds: string[]): Promise<EstablishmentView[]>;
  /** The room type of the establishment, with its unit ids; null when the establishment has no such type. */
  findRoomType(establishmentId: string, roomTypeId: string): Promise<RoomTypeView | null>;
  /** The room type by its own id, with its unit ids; null when there is none. */
  findRoomTypeById(roomTypeId: string): Promise<RoomTypeView | null>;
  /** The room type the listing is a unit of, with its unit ids; null when it is a unit of none (ADR 149). */
  findRoomTypeOfUnit(listingId: string): Promise<RoomTypeView | null>;
  /**
   * The room types of the published establishments of the place — of a city (whatever its case), placed in an area (its edges inclusive;
   * an establishment with no place is in none), or both — that take at least `guests` in one unit, in the stated order: by currency, in
   * the order of its code, then the lowest nightly price first, then by id. The place only removes types, never reorders them. The same
   * for everyone.
   */
  findPublishedRoomTypes(place: RoomTypePlace, guests: number): Promise<RoomTypeView[]>;
}
