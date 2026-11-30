import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

import { DetachUnitCommandEvent } from './DetachUnitCommandEvent';

/**
 * Detaches a unit from its room type, as the owner or a manager of its organisation; Listings searches its listing on its own again,
 * through its policy on UnitDetached. Answers `{ unitId }`.
 */
export class DetachUnitCommandHandler extends CommandHandler<DetachUnitCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DetachUnitCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const detached = roomType.data.detachUnit(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      payload.unitId,
      this.clock(),
    );
    if (detached.isFailure()) return detached;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ unitId: detached.data });
  }
}
