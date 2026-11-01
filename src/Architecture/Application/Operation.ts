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
   * Settles once every subscriber the message was handed to has ended its reaction — committed or
   * rolled back its transaction. A bus that knows sets it; the outbox's relay acknowledges an entry
   * only then, so a crash before a reaction commits leaves the fact pending, for the next relay (ADR 9).
   */
  handled?: Promise<unknown>;
}
