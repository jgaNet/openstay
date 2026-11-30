import { IResult } from '@Architecture/Domain';

import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

/** Loads and saves room types. It never hands out an identity: a type's id is born when it is added, a unit's when it is. */
export interface IRoomTypeRepository {
  findById(id: string): Promise<RoomType | null>;
  /** The room type the listing is a unit of, or null when it is a unit of none: a listing is a unit of one type at most. */
  findByUnit(listingId: string): Promise<RoomType | null>;
  /** Saves the room type at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(roomType: RoomType): Promise<IResult<undefined>>;
}
