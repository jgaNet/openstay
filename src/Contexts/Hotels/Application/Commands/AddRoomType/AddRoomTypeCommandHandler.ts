import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';
import {
  checkNightlyPrice,
  checkRoomType,
  checkRoomTypeLanguage,
} from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { AddRoomTypeCommandEvent } from './AddRoomTypeCommandEvent';

/**
 * Adds a room type to an establishment, as the owner or a manager of its organisation; the type takes the establishment's place,
 * currency, organisation and host, and the language it is written in when one is given, which its units take. Its answer is the new type's id.
 */
export class AddRoomTypeCommandHandler extends CommandHandler<AddRoomTypeCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddRoomTypeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const establishment = await establishmentOf(this.establishments, payload.establishmentId);
    if (establishment.isFailure()) return establishment;

    const details = checkRoomType(payload);
    if (details.isFailure()) return details;
    const nightlyPrice = checkNightlyPrice(payload.nightlyPrice);
    if (nightlyPrice.isFailure()) return nightlyPrice;
    const language = checkRoomTypeLanguage(payload.language);
    if (language.isFailure()) return language;

    const { organisationId, hostId, place } = establishment.data;
    const added = RoomType.addType({
      establishment: { id: payload.establishmentId, organisationId, hostId, ...place },
      by: await actorIn(organisationId, by.data, this.actors),
      details: details.data,
      nightlyPrice: nightlyPrice.data,
      language: language.data,
      at: this.clock(),
    });
    if (added.isFailure()) return added;

    const saved = await this.roomTypes.save(added.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(added.data, context);
    return Result.ok({ id: added.data._id.value });
  }
}
