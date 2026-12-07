import { Event, publicName } from '@Architecture/Domain';
import { IOperation } from '@Architecture/Application';

import { OperationRecord } from '@Contexts/Tracker/Application/ReadModel/OperationRecord';

/**
 * The projection itself: from what the bus knows about an operation to what a client may
 * see. It keeps the trace and the caller (and the administrator acting as the caller, ADR 124), drops the execution context (logger, bus, unit of
 * work have no place in a read model) and the payload (it may carry a secret), and flattens
 * the Result into `result` / `error`: the error is the name of the rule that refused, a string (ADR 53, the API's shapes).
 */
export function toOperationRecord(operation: IOperation<Event<unknown>>): OperationRecord {
  const { result } = operation;

  return {
    id: operation.id,
    name: publicName(operation.event),
    status: operation.status,
    traceId: operation.context.traceId,
    subjectId: operation.context.auth.subjectId || undefined,
    actingAdministratorId: operation.context.auth.actingAdministratorId || undefined,
    result: result?.isSuccess() ? result.data : undefined,
    error: result?.isFailure() ? result.error.type : undefined,
    createdAt: operation.createdAt,
    finishedAt: operation.finishedAt,
  };
}
