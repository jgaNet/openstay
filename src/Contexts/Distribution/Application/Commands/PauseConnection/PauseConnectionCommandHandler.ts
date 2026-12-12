import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { connectionOf } from '@Contexts/Distribution/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { PauseConnectionCommandEvent } from './PauseConnectionCommandEvent';

/** Pauses the connection: what the channel manager sends is recorded and applied to nothing until it is resumed, as the owner or a manager of the establishment's organisation. Answers `{ id }`, the connection's. */
export class PauseConnectionCommandHandler extends CommandHandler<PauseConnectionCommandEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PauseConnectionCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return by;

    const connection = await connectionOf(this.connections, payload.connectionId);
    if (connection.isFailure()) return connection;

    const done = connection.data.pause(
      await actorIn(connection.data.organisationId, by.data, this.actors),
      this.clock(),
    );
    if (done.isFailure()) return done;

    const saved = await this.connections.save(connection.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(connection.data, context);
    return Result.ok({ id: done.data });
  }
}
