import { IResult } from '@Architecture/Domain';

/**
 * The ids of the provider's events already applied (ADR 31, ADR 32): a webhook is applied once, and a second delivery of it is answered
 * as handled. Each id is kept in the transaction that applies the event, so a rolled-back event leaves no id behind.
 */
export interface IProviderEvents {
  recorded(eventId: string): Promise<boolean>;
  record(eventId: string, type: string): Promise<IResult<unknown>>;
}
