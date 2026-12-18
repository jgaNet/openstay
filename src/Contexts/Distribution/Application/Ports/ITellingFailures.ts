import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

/**
 * The tellings that failed and are tried again from the outbox, by connection: a reaction that fails rolls back what it would have
 * saved, so its failure is noted here, beside the transaction (committed whatever the reaction's transaction does), and the activity shows it as not told yet until a later attempt tells it.
 */
export interface ITellingFailures {
  failed(connectionId: string, failure: NotToldView): Promise<void>;
  succeeded(connectionId: string, bookingId: string, subject: NotToldView['subject']): Promise<void>;
  of(connectionId: string): Promise<NotToldView[]>;
}
