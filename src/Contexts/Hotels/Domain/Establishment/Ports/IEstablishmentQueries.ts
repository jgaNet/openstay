import { EstablishmentView, RoomTypeView } from '@Contexts/Hotels/Domain/Establishment/ReadModels';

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
  /**
   * The room types of the published establishments of a city (whatever its case) that take at least `guests` in one unit, in the stated
   * order: by currency, in the order of its code, then the lowest nightly price first, then by id. The same for everyone.
   */
  findPublishedRoomTypes(city: string, guests: number): Promise<RoomTypeView[]>;
}
