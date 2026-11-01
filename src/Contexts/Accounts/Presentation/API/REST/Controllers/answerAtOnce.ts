import { v4 as uuidv4 } from 'uuid';

import { CommandHandler, ExecutionContext, IOperation, OperationStatus } from '@Architecture/Application';
import { CommandEvent, IResult, Result, UnknownException } from '@Architecture/Domain';

/**
 * Runs a command now, for a request that is answered at once: the handler is run directly, with an
 * operation of its own, and its outcome is what it returned. Not through the bus, so no operation
 * is recorded: there is nothing to follow, since the answer is already the outcome.
 */
export async function answerAtOnce<T extends CommandEvent<unknown>>(
  handler: CommandHandler<T>,
  event: T,
  context: ExecutionContext,
): Promise<IResult<unknown>> {
  const operation: IOperation<T> = {
    id: uuidv4(),
    status: OperationStatus.PENDING,
    event,
    context,
    createdAt: new Date(),
    failed(error) {
      operation.status = OperationStatus.ERROR;
      operation.result = Result.fail(error);
      operation.finishedAt = new Date();
      return operation;
    },
    success(value) {
      operation.status = OperationStatus.SUCCESS;
      operation.result = Result.ok(value);
      operation.finishedAt = new Date();
      return operation;
    },
    sent() {
      operation.status = OperationStatus.SENT;
      return operation;
    },
  };

  const done = await handler.handle(operation);
  return done.result ?? Result.fail(new UnknownException('The command ended without an outcome'));
}
