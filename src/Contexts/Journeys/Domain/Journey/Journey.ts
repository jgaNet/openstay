import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  JOURNEY_KINDS,
  JOURNEY_STATUSES,
  JourneyConstraintsInput,
  JourneyKind,
  JourneySnapshot,
  JourneyStatus,
} from './DTOs';
import { JourneyConstraints } from './JourneyConstraints';
import { JourneyAbandonedEvent, JourneyConstraintsChangedEvent, JourneyStartedEvent } from './JourneyEvents';
import { journeyNotFound, JourneyNotOpen } from './JourneyExceptions';

/**
 * A person's goal on Akoste, kept until it is reached or given up (ADR 195): of one kind, BookAccommodation, its owner the account that
 * started it, its constraints at a revision — 1 at its start, one more at each change of them. It guides and books nothing: abandoning
 * it cancels nothing. Its owner alone reads, changes or abandons it; to anyone else it is not there. Its id is born here.
 */
export class Journey extends AggregateRoot {
  readonly #kind: JourneyKind;
  readonly #ownerId: string;
  #revision: number;
  #status: JourneyStatus;
  #constraints: JourneyConstraints;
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
      rest.revision < 1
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
      startedAt: this.#startedAt,
      changedAt: this.#changedAt,
    };
  }
}
