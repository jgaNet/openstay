import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { OrganisationCreatedEvent } from '@Contexts/Accounts/Domain/Organisation/Events/OrganisationEvents';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';

/** What the database holds of an organisation, as it was last written. */
export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  version: number;
}

/**
 * A company a host lets places as. Its owner is the host who created it, and only its owner acts on it. The aggregate
 * generates its own identity and records its creation; the time is a parameter, so the same input gives the same organisation.
 */
export class Organisation extends AggregateRoot {
  readonly ownerId: string;
  readonly createdAt: string;
  #name: OrganisationName;

  private constructor(id: Id, name: OrganisationName, ownerId: string, createdAt: string, version: number) {
    super(id, version);
    this.#name = name;
    this.ownerId = ownerId;
    this.createdAt = createdAt;
  }

  get name(): string {
    return this.#name.text;
  }

  /**
   * A host registers an organisation under a name of 1 to 100 characters: a refusal is a failed Result, nothing is recorded.
   * The factory is `register()`, the rule's name for a creation that is a registration; Account's own is `create()`, and the
   * inventory reads two aggregates' `create()` as one behaviour of each (ADR 27).
   */
  static register({
    name,
    ownerId,
    createdAt = new Date().toISOString(),
  }: {
    name: string;
    ownerId: string;
    createdAt?: string;
  }): IResult<Organisation> {
    const parsed = OrganisationName.create(name);
    if (parsed.isFailure()) return parsed;

    const organisation = new Organisation(Id.generate(), parsed.data, ownerId, createdAt, 0);
    organisation.record(OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId }));
    return Result.ok(organisation);
  }

  /** Rebuilds an organisation from storage: records nothing, and corrupted storage is a programming error, not a refusal. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.create(snapshot.name);
    if (name.isFailure()) throw new Error(`Corrupted name of organisation ${snapshot.id}`);

    return new Organisation(new Id(snapshot.id), name.data, snapshot.ownerId, snapshot.createdAt, snapshot.version);
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.name,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      version: this.version,
    };
  }
}
