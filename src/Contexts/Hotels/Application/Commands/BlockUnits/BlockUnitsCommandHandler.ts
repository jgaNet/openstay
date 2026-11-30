import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { Nights } from '@Contexts/Hotels/Domain/Nights';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { checkUnitCount } from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { BlockUnitsCommandEvent } from './BlockUnitsCommandEvent';

/**
 * Blocks a few units of a room type for some nights, as the owner or a manager of its organisation: the type chooses the first units
 * free on every night, as each unit's calendar says now (UnitNights), and Booking blocks each calendar through its policy on
 * UnitsBlocked. Answers `{ unitIds, from, to }`.
 */
export class BlockUnitsCommandHandler extends CommandHandler<BlockUnitsCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly nights: IUnitNights,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: BlockUnitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const count = checkUnitCount(payload.count);
    if (count.isFailure()) return count;
    const range = Nights.create(payload);
    if (range.isFailure()) return range;

    const at = this.clock();
    const states = await this.nights.statesOf(roomType.data.unitIds, range.data.list(), at);
    const blocked = roomType.data.blockUnits(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      count.data,
      range.data,
      states,
      at,
    );
    if (blocked.isFailure()) return blocked;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ unitIds: blocked.data, from: range.data.from, to: range.data.to });
  }
}
