import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { EstablishmentLocation } from '@Contexts/Hotels/Domain/Establishment/EstablishmentLocation';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

import { LocateEstablishmentCommandEvent } from './LocateEstablishmentCommandEvent';

/**
 * Places an establishment on the map, or moves it, as the owner or a manager of its organisation (the establishment-location storm):
 * the units of every room type of it, as the repository answers them when the command runs, are named in EstablishmentLocated, and
 * Listings places each as LocateListing would, through Hotels' policy. Its answer is the establishment's id.
 */
export class LocateEstablishmentCommandHandler extends CommandHandler<LocateEstablishmentCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LocateEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const location = EstablishmentLocation.create({ latitude: payload.latitude, longitude: payload.longitude });
    if (location.isFailure()) return location;

    const establishment = await establishmentOf(this.establishments, payload.establishmentId);
    if (establishment.isFailure()) return establishment;

    const located = establishment.data.locate(
      await actorIn(establishment.data.organisationId, by.data, this.actors),
      location.data,
      await this.roomTypes.unitIdsOfEstablishment(payload.establishmentId),
      this.clock(),
    );
    if (located.isFailure()) return located;

    const saved = await this.establishments.save(establishment.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(establishment.data, context);
    return Result.ok({ id: located.data });
  }
}
