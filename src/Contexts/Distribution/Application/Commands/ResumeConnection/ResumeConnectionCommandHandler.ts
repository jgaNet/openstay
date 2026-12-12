import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Distribution/Application/Actors';
import { connectionOf } from '@Contexts/Distribution/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { ResumeConnectionCommandEvent } from './ResumeConnectionCommandEvent';

/** Resumes a paused connection: what the channel manager sends is applied again, as the owner or a manager of the establishment's organisation. Answers `{ id }`, the connection's. */
export class ResumeConnectionCommandHandler extends CommandHandler<ResumeConnectionCommandEvent> {
  constructor(
    private readonly connections: IConnectionRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ResumeConnectionCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Distribution');
    if (by.isFailure()) return by;

    const connection = await connectionOf(this.connections, payload.connectionId);
    if (connection.isFailure()) return connection;

    const done = connection.data.resume(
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
