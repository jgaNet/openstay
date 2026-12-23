import { IEvent, IResult } from '@Architecture/Domain';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';

export enum OperationStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  SENT = 'SENT',
  ERROR = 'ERROR',
}

export interface IOperation<T extends IEvent<unknown>, S extends OperationStatus = OperationStatus> {
  id: string;
  status: S;
  event: T;
  createdAt: Date;
  finishedAt?: Date;
  result?: IResult<unknown>;
  context: ExecutionContext;
  failed: (error: unknown) => IOperation<T>;
  success: (value?: unknown) => IOperation<T>;
  sent: () => IOperation<T>;
  /**
   * The subscriber this delivery is for, when the message came from the bus's subscriptions: the key the
   * unit of work's inbox records it under (ADR 24), so a subscriber that already handled the message does not again.
   */
  subscriber?: string;
  /**
   * Resolves once every subscriber has finished with the message, its reaction committed or failed
   * (ADR 11), with whether every one succeeded (ADR 13). The outbox relay waits for it before it
   * marks the entry published, and marks it only when every reaction succeeded, so a crash while a
   * reaction runs, or a reaction that failed, leaves the fact pending, to be delivered again. Absent
   * when nothing was subscribed to it by a bus that tracks completion; `undefined` means success.
   */
  settled?: Promise<boolean | void>;
  /**
   * Resolves once the command is stored, committed, to be run again if its process stops before its handler decides it (ADR 219);
   * rejects if it could not be stored, and nothing then runs it. Absent when the bus stores nothing: a fact, or a bus with no store.
   * The transport answers `202` only once it has resolved, and the handler runs the command once under its id.
   */
  stored?: Promise<void>;
}
