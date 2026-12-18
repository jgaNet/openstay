import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';

/**
 * The tellings that failed, kept in memory, for the tests: the last failure of each booking and subject, until an attempt tells it. The
 * application keeps them in the database (PostgresTellingFailures).
 */
export class InMemoryTellingFailures implements ITellingFailures {
  readonly #failures = new Map<string, NotToldView[]>();

  async failed(connectionId: string, failure: NotToldView): Promise<void> {
    const kept = (this.#failures.get(connectionId) ?? []).filter(
      each => each.bookingId !== failure.bookingId || each.subject !== failure.subject,
    );
    this.#failures.set(connectionId, [{ ...failure }, ...kept]);
  }

  async succeeded(connectionId: string, bookingId: string, subject: NotToldView['subject']): Promise<void> {
    const kept = this.#failures.get(connectionId);
    if (!kept) return;
    this.#failures.set(
      connectionId,
      kept.filter(each => each.bookingId !== bookingId || each.subject !== subject),
    );
  }

  async of(connectionId: string): Promise<NotToldView[]> {
    return (this.#failures.get(connectionId) ?? []).map(each => ({ ...each }));
  }
}
