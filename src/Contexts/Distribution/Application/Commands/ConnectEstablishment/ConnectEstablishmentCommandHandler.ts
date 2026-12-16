import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IHotelCodes } from '@Contexts/Distribution/Application/Ports/IHotelCodes';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { mayChange } from '@Contexts/Distribution/Domain/Actor';
import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { NotAnEstablishmentManager } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { ConnectEstablishmentCommandEvent } from './ConnectEstablishmentCommandEvent';

/**
 * Connects an establishment to its property in the channel manager (`channel`), as the owner or a manager of its organisation (ADR
 * 149). The establishment and its organisation are Hotels' (RoomTypes); an establishment has one connection, and a disconnected or
 * pending one is connected again. The connection is pending, with a hotel code drawn for it (IHotelCodes, ADR 162), which the host
 * enters in the channel manager for the property: it is connected when the channel manager sends it. The property's id is the host's
 * word and reserves nothing: another establishment naming it takes nothing from this one. Answers `{ id, hotelCode,
 * hotelCodeExpiresAt }`, to the host who connected it only.
 */
export class ConnectEstablishmentCommandHandler extends CommandHandler<ConnectEstablishmentCommandEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly roomTypes: IRoomTypes,
    private readonly actors: IEstablishmentActors,
    private readonly hotelCodes: IHotelCodes,
    private readonly channel: string,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ConnectEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return by;

    const establishment = await this.roomTypes.ofEstablishment(payload.establishmentId);
    if (!establishment) {
      return Result.fail(new NotFoundException('Distribution', 'Establishment not found', payload));
    }
    const actor = await actorIn(establishment.organisationId, by.data, this.actors);
    if (!mayChange(actor)) return Result.fail(new NotAnEstablishmentManager());

    const at = this.clock();
    const hotelCode = this.hotelCodes.generate();
    const existing = await this.connections.findByEstablishment(establishment.establishmentId);
    let connection: Connection;
    if (existing) {
      const reconnected = existing.reconnect(actor, payload.propertyId, hotelCode, at);
      if (reconnected.isFailure()) return reconnected;
      connection = existing;
    } else {
      const made = Connection.connect({
        establishment: { id: establishment.establishmentId, organisationId: establishment.organisationId },
        by: actor,
        channel: this.channel,
        propertyId: payload.propertyId,
        hotelCode,
        at,
      });
      if (made.isFailure()) return made;
      connection = made.data;
    }

    const saved = await this.connections.save(connection);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(connection, context);
    return Result.ok({
      id: connection._id.value,
      hotelCode: connection.hotelCode,
      hotelCodeExpiresAt: connection.hotelCodeExpiresAt?.toISOString() ?? null,
    });
  }
}
