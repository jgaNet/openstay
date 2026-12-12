import { IResult } from '@Architecture/Domain';

import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

/** Loads and saves room types. It never hands out an identity: a type's id is born when it is added, a unit's when it is. */
export interface IRoomTypeRepository {
  findById(id: string): Promise<RoomType | null>;
  /** The room type the listing is a unit of, or null when it is a unit of none: a listing is a unit of one type at most. */
  findByUnit(listingId: string): Promise<RoomType | null>;
  /**
   * The units of every room type of the establishment, the types in the order they were added and each type's units in theirs: what the
   * establishment's place on the map reaches (the establishment-location storm).
   */
  unitIdsOfEstablishment(establishmentId: string): Promise<string[]>;
  /** The room types of the establishment, in the order they were added (ADR 149). */
  findByEstablishment(establishmentId: string): Promise<RoomType[]>;
  /** Saves the room type at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(roomType: RoomType): Promise<IResult<undefined>>;
}
