import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

/** The connection of this id, or the refusal that there is none. */
export async function connectionOf(
  connections: IConnectionRepository,
  connectionId: string,
): Promise<IResult<Connection>> {
  const connection = await connections.findById(connectionId);
  return connection
    ? Result.ok(connection)
    : Result.fail(new NotFoundException('Distribution', 'Connection not found', { connectionId }));
}
