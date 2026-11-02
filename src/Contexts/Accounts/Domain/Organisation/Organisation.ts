import { AggregateRoot, Id } from '@Architecture/Domain';

import { OrganisationCreatedEvent } from './OrganisationEvents';
import { OrganisationName } from './OrganisationName';

export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * An organisation: a company a host lets places as. Its owner is the host who created it, and it has one name, given
 * when it is created. Who else may act for it is not decided here yet: until it is, the owner alone does.
 */
export class Organisation extends AggregateRoot {
  readonly #name: OrganisationName;
  readonly #ownerId: Id;

  private constructor(id: Id, name: OrganisationName, ownerId: Id, version: number) {
    super(id, version);
    this.#name = name;
    this.#ownerId = ownerId;
  }

  /** A new organisation records that its owner created it, with its id. The name is validated by its value object. */
  static create({ ownerId, name }: { ownerId: Id; name: OrganisationName }): Organisation {
    const organisation = new Organisation(Id.generate(), name, ownerId, 0);
    organisation.record(
      OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId: ownerId.value }),
    );
    return organisation;
  }

  /** Rebuilds an organisation from storage. It records nothing, and throws on a name it could not hold. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.create(snapshot.name);
    if (name.isFailure()) throw new Error(`Organisation ${snapshot.id} holds an invalid name`);

    return new Organisation(new Id(snapshot.id), name.data, new Id(snapshot.ownerId), snapshot.version);
  }

  get name(): OrganisationName {
    return this.#name;
  }

  get ownerId(): Id {
    return this.#ownerId;
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.#name.value,
      ownerId: this.#ownerId.value,
      version: this.version,
    };
  }
}
