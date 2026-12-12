import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { mayChange } from '@Contexts/Distribution/Domain/Actor';
import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import {
  ConnectionAlreadyThere,
  NotAnEstablishmentManager,
  PropertyAlreadyConnected,
} from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { ConnectEstablishmentCommandEvent } from './ConnectEstablishmentCommandEvent';

/**
 * Connects an establishment to its property in the channel manager (`channel`), as the owner or a manager of its organisation (ADR
 * 149). The establishment and its organisation are Hotels' (RoomTypes); an establishment has one connection, and a disconnected one is
 * connected again; a property connected to another establishment is refused. Answers `{ id }`, the connection's.
 */
export class ConnectEstablishmentCommandHandler extends CommandHandler<ConnectEstablishmentCommandEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly roomTypes: IRoomTypes,
    private readonly actors: IEstablishmentActors,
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

    const propertyId = typeof payload.propertyId === 'string' ? payload.propertyId.trim() : '';
    const other = await this.connections.findByProperty(this.channel, propertyId);
    if (other && other.establishmentId !== establishment.establishmentId && other.status !== 'disconnected') {
      return Result.fail(new PropertyAlreadyConnected(propertyId));
    }

    const at = this.clock();
    const existing = await this.connections.findByEstablishment(establishment.establishmentId);
    let connection: Connection;
    if (existing) {
      if (existing.status !== 'disconnected')
        return Result.fail(new ConnectionAlreadyThere(establishment.establishmentId));
      const reconnected = existing.reconnect(actor, payload.propertyId, at);
      if (reconnected.isFailure()) return reconnected;
      connection = existing;
    } else {
      const made = Connection.connect({
        establishment: { id: establishment.establishmentId, organisationId: establishment.organisationId },
        by: actor,
        channel: this.channel,
        propertyId: payload.propertyId,
        at,
      });
      if (made.isFailure()) return made;
      connection = made.data;
    }

    const saved = await this.connections.save(connection);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(connection, context);
    return Result.ok({ id: connection._id.value });
  }
}
