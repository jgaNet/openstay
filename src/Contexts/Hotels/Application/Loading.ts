import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

/** The establishment of this id, or the refusal that there is none. */
export async function establishmentOf(
  establishments: IEstablishmentRepository,
  establishmentId: string,
): Promise<IResult<Establishment>> {
  const establishment = await establishments.findById(establishmentId);
  return establishment
    ? Result.ok(establishment)
    : Result.fail(new NotFoundException('Hotels', 'Establishment not found', { establishmentId }));
}

/** The room type of this id in this establishment, or the refusal that the establishment has none such. */
export async function roomTypeOf(
  roomTypes: IRoomTypeRepository,
  establishmentId: string,
  roomTypeId: string,
): Promise<IResult<RoomType>> {
  const roomType = await roomTypes.findById(roomTypeId);
  return roomType && roomType.establishmentId === establishmentId
    ? Result.ok(roomType)
    : Result.fail(new NotFoundException('Hotels', 'Room type not found', { establishmentId, roomTypeId }));
}
