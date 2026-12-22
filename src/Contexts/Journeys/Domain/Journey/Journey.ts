import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  JOURNEY_KINDS,
  JOURNEY_STATUSES,
  JourneyConstraintsInput,
  JourneyKind,
  JourneyQuoteNote,
  JourneySnapshot,
  JourneyStatus,
} from './DTOs';
import { JourneyConstraints } from './JourneyConstraints';
import {
  JourneyAbandonedEvent,
  JourneyConstraintsChangedEvent,
  JourneyListingChosenEvent,
  JourneyQuoteNotedEvent,
  JourneyStartedEvent,
} from './JourneyEvents';
import {
  JourneyListingNotFound,
  journeyNotFound,
  JourneyNotOpen,
  JourneyQuoteNotForListing,
  JourneyQuoteNotFound,
} from './JourneyExceptions';

/**
 * A person's goal on Akoste, kept until it is reached or given up (ADR 195): of one kind, BookAccommodation, its owner the account that
 * started it, its constraints at a revision — 1 at its start, one more at each change of them. It guides and books nothing: abandoning
 * it cancels nothing. Its owner alone reads, changes or abandons it; to anyone else it is not there. Its id is born here.
 *
 * It keeps the references its owner noted, each checked against the context that owns it as the handler reads it: the listing chosen
 * (Listings') and the quote noted (Booking's), with the revision it was noted at. Choosing and noting raise no revision: only what the
 * person asks for does, and a quote noted at an earlier revision is shown as earlier, never as current.
 */
export class Journey extends AggregateRoot {
  readonly #kind: JourneyKind;
  readonly #ownerId: string;
  #revision: number;
  #status: JourneyStatus;
  #constraints: JourneyConstraints;
  #listingId: string | null;
  #quote: JourneyQuoteNote | null;
  readonly #startedAt: string;
  #changedAt: string;

  private constructor(
    id: Id,
    version: number,
    s: Omit<JourneySnapshot, 'id' | 'version' | 'constraints'> & { constraints: JourneyConstraints },
  ) {
    super(id, version);
    this.#kind = s.kind;
    this.#ownerId = s.ownerId;
    this.#revision = s.revision;
    this.#status = s.status;
    this.#constraints = s.constraints;
    this.#listingId = s.listingId;
    this.#quote = s.quote;
    this.#startedAt = s.startedAt;
    this.#changedAt = s.changedAt;
  }

  /** An account starts a journey to book a place, with the constraints it gives, any or none, at revision 1. */
  static startBooking(input: { ownerId: string; constraints: JourneyConstraintsInput; at: Date }): IResult<Journey> {
    const constraints = JourneyConstraints.create(input.constraints);
    if (constraints.isFailure()) return constraints;

    const at = input.at.toISOString();
    const journey = new Journey(Id.generate(), 0, {
      kind: 'BookAccommodation',
      ownerId: input.ownerId,
      revision: 1,
      status: 'open',
      constraints: constraints.data,
      listingId: null,
      quote: null,
      startedAt: at,
      changedAt: at,
    });
    journey.record(
      JourneyStartedEvent.set({
        journeyId: journey.id,
        by: input.ownerId,
        at,
        kind: 'BookAccommodation',
        revision: 1,
      }),
    );
    return Result.ok(journey);
  }

  /** Rebuilds a journey from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: JourneySnapshot): Journey {
    const { id, version, constraints, ...rest } = snapshot;
    if (
      !rest.ownerId ||
      !JOURNEY_KINDS.includes(rest.kind) ||
      !JOURNEY_STATUSES.includes(rest.status) ||
      !Number.isInteger(rest.revision) ||
      rest.revision < 1 ||
      (rest.listingId !== null && (typeof rest.listingId !== 'string' || !rest.listingId)) ||
      (rest.quote !== null &&
        (!rest.quote.id || !Number.isInteger(rest.quote.revision) || rest.quote.revision > rest.revision))
    ) {
      throw new Error(`Corrupted journey ${id}`);
    }
    return new Journey(new Id(id), version, { ...rest, constraints: JourneyConstraints.fromValue(constraints) });
  }

  get id(): string {
    return this._id.value;
  }

  get revision(): number {
    return this.#revision;
  }

  /**
   * Its owner changes the constraints: the parts named are replaced, those sent as `null` cleared, the others kept. A change that
   * changes something raises the revision and records it; one that changes nothing records nothing. A journey no longer open is
   * refused JourneyNotOpen.
   */
  changeConstraints(input: { by: string; changes: JourneyConstraintsInput; at: Date }): IResult<undefined> {
    if (input.by !== this.#ownerId) return Result.fail(journeyNotFound());
    if (this.#status !== 'open') return Result.fail(new JourneyNotOpen(this.#status));

    const changed = this.#constraints.with(input.changes);
    if (changed.isFailure()) return changed;
    if (changed.data.equals(this.#constraints)) return Result.ok(undefined);

    const at = input.at.toISOString();
    this.#constraints = changed.data;
    this.#revision += 1;
    this.#changedAt = at;
    this.record(JourneyConstraintsChangedEvent.set({ journeyId: this.id, by: input.by, at, revision: this.#revision }));
    return Result.ok(undefined);
  }

  /**
   * Its owner chooses the listing they want to book, as Listings answered the handler for it: `available` false when no published
   * listing has the id, refused JourneyListingNotFound. Choosing the listing already chosen changes nothing; choosing another drops the
   * quote noted, which was for the one before. The revision stays: a choice is not a change of what the person asks for.
   */
  chooseListing(input: { by: string; listingId: string; available: boolean; at: Date }): IResult<undefined> {
    if (input.by !== this.#ownerId) return Result.fail(journeyNotFound());
    if (this.#status !== 'open') return Result.fail(new JourneyNotOpen(this.#status));
    if (!input.available) return Result.fail(new JourneyListingNotFound(input.listingId));
    if (this.#listingId === input.listingId) return Result.ok(undefined);

    this.#choose(input.listingId, input.by, input.at.toISOString());
    this.#quote = null;
    return Result.ok(undefined);
  }

  /**
   * Its owner notes the quote Booking gave them, as Booking answered the handler for it: `quote` null when it is not the caller's or
   * not there, refused JourneyQuoteNotFound; a quote of another listing than the one chosen is refused JourneyQuoteNotForListing.
   * With no listing chosen yet, the quote's listing is chosen with it. The quote is kept with the revision it is noted at; noting the
   * same quote at the same revision changes nothing.
   */
  noteQuote(input: { by: string; quoteId: string; quote: { listingId: string } | null; at: Date }): IResult<undefined> {
    if (input.by !== this.#ownerId) return Result.fail(journeyNotFound());
    if (this.#status !== 'open') return Result.fail(new JourneyNotOpen(this.#status));
    if (!input.quote) return Result.fail(new JourneyQuoteNotFound(input.quoteId));
    if (this.#listingId !== null && this.#listingId !== input.quote.listingId)
      return Result.fail(new JourneyQuoteNotForListing(input.quoteId, this.#listingId));
    if (this.#quote?.id === input.quoteId && this.#quote.revision === this.#revision) return Result.ok(undefined);

    const at = input.at.toISOString();
    if (this.#listingId === null) this.#choose(input.quote.listingId, input.by, at);
    this.#quote = { id: input.quoteId, revision: this.#revision };
    this.#changedAt = at;
    this.record(
      JourneyQuoteNotedEvent.set({
        journeyId: this.id,
        by: input.by,
        at,
        quoteId: input.quoteId,
        revision: this.#revision,
      }),
    );
    return Result.ok(undefined);
  }

  #choose(listingId: string, by: string, at: string): void {
    this.#listingId = listingId;
    this.#changedAt = at;
    this.record(JourneyListingChosenEvent.set({ journeyId: this.id, by, at, listingId }));
  }

  /** Its owner gives the journey up; nothing it led to is cancelled. A journey no longer open is refused JourneyNotOpen. */
  abandon(input: { by: string; at: Date }): IResult<undefined> {
    if (input.by !== this.#ownerId) return Result.fail(journeyNotFound());
    if (this.#status !== 'open') return Result.fail(new JourneyNotOpen(this.#status));

    const at = input.at.toISOString();
    this.#status = 'abandoned';
    this.#changedAt = at;
    this.record(JourneyAbandonedEvent.set({ journeyId: this.id, by: input.by, at }));
    return Result.ok(undefined);
  }

  toSnapshot(): JourneySnapshot {
    return {
      id: this.id,
      version: this.version,
      kind: this.#kind,
      ownerId: this.#ownerId,
      revision: this.#revision,
      status: this.#status,
      constraints: this.#constraints.toValue(),
      listingId: this.#listingId,
      quote: this.#quote ? { ...this.#quote } : null,
      startedAt: this.#startedAt,
      changedAt: this.#changedAt,
    };
  }
}
