import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';
import { TellingAttempts } from '@Contexts/Distribution/Domain/Connection/TellingRetries';

/**
 * The tellings that failed and are tried again from the outbox, by connection: a reaction that fails rolls back what it would have
 * saved, so its failure is noted here, beside the transaction (committed whatever the reaction's transaction does), and the activity shows it as not told yet until a later attempt tells it.
 */
export interface ITellingFailures {
  /** One more failure of the booking's telling of `subject`: counted, its first kept, its reason and time the last. */
  failed(connectionId: string, failure: NotToldView): Promise<void>;
  /** How many times the booking's telling of `subject` failed, the first and the last time, or null when it did not fail since told. */
  attemptsOf(connectionId: string, bookingId: string, subject: NotToldView['subject']): Promise<TellingAttempts | null>;
  succeeded(connectionId: string, bookingId: string, subject: NotToldView['subject']): Promise<void>;
  of(connectionId: string): Promise<NotToldView[]>;
}
