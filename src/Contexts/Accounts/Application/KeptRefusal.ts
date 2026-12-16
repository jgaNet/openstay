import { IOperation } from '@Architecture/Application';
import { Exception, IEvent } from '@Architecture/Domain';

/**
 * A refusal that changed the account, given back once the account is saved (request 76, ADR 155): a wrong code or a wrong password
 * is counted, and the count must be kept though the command is refused. A refusal rolls a transaction back, so the handler saves
 * the account and answers this as the result of `execute()`; `refusedOnceKept` then marks the operation as refused, by the rule's
 * name, as a refused command is.
 */
export class KeptRefusal {
  constructor(readonly refusal: Exception) {}
}

/** The operation as `handle()` answers it: refused by the kept refusal's rule when `execute()` answered one, as it was otherwise. */
export function refusedOnceKept<T extends IEvent<unknown>>(
  operation: IOperation<T>,
  handled: IOperation<T>,
): IOperation<T> {
  const kept = handled.result?.isSuccess() ? handled.result.data : undefined;
  return kept instanceof KeptRefusal ? operation.failed(kept.refusal) : handled;
}
