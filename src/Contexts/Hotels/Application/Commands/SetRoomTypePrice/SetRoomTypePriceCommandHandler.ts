import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { checkNightlyPrice } from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { SetRoomTypePriceCommandEvent } from './SetRoomTypePriceCommandEvent';

/**
 * Sets the nightly price of a room type, as the owner or a manager of its organisation; its policy says it to Pricing, which prices
 * each unit (the hotels storm). Its answer is the type's id.
 */
export class SetRoomTypePriceCommandHandler extends CommandHandler<SetRoomTypePriceCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetRoomTypePriceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const nightlyPrice = checkNightlyPrice(payload.nightlyPrice);
    if (nightlyPrice.isFailure()) return nightlyPrice;

    const priced = roomType.data.setPrice(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      nightlyPrice.data,
      this.clock(),
    );
    if (priced.isFailure()) return priced;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ id: priced.data });
  }
}
