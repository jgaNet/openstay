import { ITellingFailures } from '@Contexts/Distribution/Application/Ports/ITellingFailures';
import { NotToldView } from '@Contexts/Distribution/Domain/Connection/ReadModels';
import { TellingAttempts } from '@Contexts/Distribution/Domain/Connection/TellingRetries';

/**
 * The tellings that failed, kept in memory, for the tests: the last failure of each booking and subject, until an attempt tells it. The
 * application keeps them in the database (PostgresTellingFailures).
 */
export class InMemoryTellingFailures implements ITellingFailures {
  readonly #failures = new Map<string, (NotToldView & { attempts: number; firstFailedAt: string })[]>();

  async failed(connectionId: string, failure: NotToldView): Promise<void> {
    const all = this.#failures.get(connectionId) ?? [];
    const before = all.find(each => each.bookingId === failure.bookingId && each.subject === failure.subject);
    const kept = all.filter(each => each !== before);
    this.#failures.set(connectionId, [
      { ...failure, attempts: (before?.attempts ?? 0) + 1, firstFailedAt: before?.firstFailedAt ?? failure.at },
      ...kept,
    ]);
  }

  async attemptsOf(
    connectionId: string,
    bookingId: string,
    subject: NotToldView['subject'],
  ): Promise<TellingAttempts | null> {
    const failure = (this.#failures.get(connectionId) ?? []).find(
      each => each.bookingId === bookingId && each.subject === subject,
    );
    return failure
      ? { attempts: failure.attempts, firstFailedAt: failure.firstFailedAt, lastFailedAt: failure.at }
      : null;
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
    return (this.#failures.get(connectionId) ?? []).map(({ bookingId, subject, reason, at }) => ({
      bookingId,
      subject,
      reason,
      at,
    }));
  }
}
