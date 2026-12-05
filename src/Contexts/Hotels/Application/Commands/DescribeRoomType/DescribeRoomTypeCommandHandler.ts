import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { checkRoomType } from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { DescribeRoomTypeCommandEvent } from './DescribeRoomTypeCommandEvent';

/**
 * Says again what a room type says of itself, as the owner or a manager of its organisation. Every unit of it is described the same way,
 * by Listings, once RoomTypeDescribed is said (the room-type-description storm). Its answer is the type's id.
 */
export class DescribeRoomTypeCommandHandler extends CommandHandler<DescribeRoomTypeCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DescribeRoomTypeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const details = checkRoomType(payload);
    if (details.isFailure()) return details;

    const described = roomType.data.describeType(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      details.data,
      this.clock(),
    );
    if (described.isFailure()) return described;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ id: described.data });
  }
}
