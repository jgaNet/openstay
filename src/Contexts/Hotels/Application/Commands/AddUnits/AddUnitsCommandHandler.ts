import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf, roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { checkUnitCount } from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { AddUnitsCommandEvent } from './AddUnitsCommandEvent';

/**
 * Adds units to a room type in a batch, as the owner or a manager of its organisation: each is born here with the id the answer names,
 * and Listings drafts each listing on its id through its policy on UnitsAdded (DOMAIN-IDENTITY), placed at the establishment's point on
 * the map when it has one, as it is when the command runs (the establishment-location storm). Answers `{ unitIds }`, in their order.
 */
export class AddUnitsCommandHandler extends CommandHandler<AddUnitsCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly establishments: IEstablishmentRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddUnitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const count = checkUnitCount(payload.count);
    if (count.isFailure()) return count;
    const establishment = await establishmentOf(this.establishments, roomType.data.establishmentId);
    if (establishment.isFailure()) return establishment;

    const added = roomType.data.addUnits(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      count.data,
      establishment.data.location,
      this.clock(),
    );
    if (added.isFailure()) return added;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ unitIds: added.data });
  }
}
