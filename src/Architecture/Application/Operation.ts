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
   * Resolves once every subscriber has finished with the message, its reaction committed or failed
   * (ADR 11), with whether every one succeeded (ADR 13). The outbox relay waits for it before it
   * marks the entry published, and marks it only when every reaction succeeded, so a crash while a
   * reaction runs, or a reaction that failed, leaves the fact pending, to be delivered again. Absent
   * when nothing was subscribed to it by a bus that tracks completion; `undefined` means success.
   */
  settled?: Promise<boolean | void>;
}
