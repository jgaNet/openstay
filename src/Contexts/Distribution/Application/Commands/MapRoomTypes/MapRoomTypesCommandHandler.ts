import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { connectionOf } from '@Contexts/Distribution/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { MapRoomTypesCommandEvent } from './MapRoomTypesCommandEvent';

/**
 * Maps the establishment's room types to the channel manager's, as the owner or a manager of its organisation: the room types it has
 * are Hotels' (RoomTypes), read when the command runs. Answers `{ id }`, the connection's.
 */
export class MapRoomTypesCommandHandler extends CommandHandler<MapRoomTypesCommandEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly roomTypes: IRoomTypes,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: MapRoomTypesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return by;

    const connection = await connectionOf(this.connections, payload.connectionId);
    if (connection.isFailure()) return connection;
    const establishment = await this.roomTypes.ofEstablishment(connection.data.establishmentId);
    if (!establishment) return Result.fail(new NotFoundException('Distribution', 'Establishment not found'));

    const mapped = connection.data.map(
      await actorIn(connection.data.organisationId, by.data, this.actors),
      payload.mappings,
      establishment.roomTypes.map(each => each.id),
      this.clock(),
    );
    if (mapped.isFailure()) return mapped;

    const saved = await this.connections.save(connection.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(connection.data, context);
    return Result.ok({ id: mapped.data });
  }
}
