import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

/**
 * The tellings that failed, kept in the process beside the transaction a failed reaction rolls back: the last failure of each booking and
 * subject, until an attempt tells it. A process that starts again forgets them, and its relay at start tries each again at once.
 */
export class InMemoryTellingFailures implements ITellingFailures {
  readonly #failures = new Map<string, NotToldView[]>();

  failed(connectionId: string, failure: NotToldView): void {
    const kept = (this.#failures.get(connectionId) ?? []).filter(
      each => each.bookingId !== failure.bookingId || each.subject !== failure.subject,
    );
    this.#failures.set(connectionId, [{ ...failure }, ...kept]);
  }

  succeeded(connectionId: string, bookingId: string, subject: NotToldView['subject']): void {
    const kept = this.#failures.get(connectionId);
    if (!kept) return;
    this.#failures.set(
      connectionId,
      kept.filter(each => each.bookingId !== bookingId || each.subject !== subject),
    );
  }

  of(connectionId: string): NotToldView[] {
    return (this.#failures.get(connectionId) ?? []).map(each => ({ ...each }));
  }
}
