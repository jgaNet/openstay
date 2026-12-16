import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  MemberAddedEvent,
  MemberPermissionChangedEvent,
  MemberRemovedEvent,
  OrganisationCreatedEvent,
} from './OrganisationEvents';
import { NotAMember, NotTheOwner, OwnerCannotBeMember } from './OrganisationExceptions';
import { OrganisationName } from './OrganisationName';
import { Permission, permissionOf } from './Permission';

export interface MemberSnapshot {
  accountId: string;
  permission: Permission;
}

export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  /** The members, in the order they were brought in. */
  members: MemberSnapshot[];
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * An organisation: a company a host lets places as. Its owner is the host who created it, and it has one name, given
 * when it is created. The owner alone brings members in, changes their permission and removes them: a member is an
 * account with a permission, and the owner is no member (docs/adr/0027-collaborators-are-read-when-the-command-runs.md).
 */
export class Organisation extends AggregateRoot {
  readonly #name: OrganisationName;
  readonly #ownerId: Id;
  readonly #members: Map<string, Permission>;

  private constructor(id: Id, name: OrganisationName, ownerId: Id, members: Map<string, Permission>, version: number) {
    super(id, version);
    this.#name = name;
    this.#ownerId = ownerId;
    this.#members = members;
  }

  /** A new organisation records that its owner created it, with its id. The name is validated by its value object. */
  static create({ ownerId, name }: { ownerId: Id; name: OrganisationName }): Organisation {
    const organisation = new Organisation(Id.generate(), name, ownerId, new Map(), 0);
    organisation.record(
      OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId: ownerId.value }),
    );
    return organisation;
  }

  /** Rebuilds an organisation from storage. It records nothing, and throws on a name or a permission it could not hold. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.create(snapshot.name);
    if (name.isFailure()) throw new Error(`Organisation ${snapshot.id} holds an invalid name`);

    const members = new Map<string, Permission>();
    for (const member of snapshot.members) {
      const permission = permissionOf(member.permission);
      if (permission.isFailure()) throw new Error(`Organisation ${snapshot.id} holds an invalid permission`);
      members.set(member.accountId, permission.data);
    }

    return new Organisation(new Id(snapshot.id), name.data, new Id(snapshot.ownerId), members, snapshot.version);
  }

  /**
   * The owner brings an account in with a permission, or changes the permission of a member it already has. Adding a
   * member the same permission again records nothing. Records `MemberAdded` or `MemberPermissionChanged`.
   */
  /**
   * Whether `by` may bring members in: the owner alone (NotTheOwner). Asked before the account an email names is looked up, so that
   * no one else learns from the refusal whether an address has an account (ADR 155).
   */
  mayAddMembers(by: Id): IResult<undefined> {
    return this.#ownerId.equals(by) ? Result.ok() : Result.fail(new NotTheOwner());
  }

  addMember({ by, accountId, permission }: { by: Id; accountId: Id; permission: Permission }): IResult<undefined> {
    if (!this.#ownerId.equals(by)) return Result.fail(new NotTheOwner());
    if (this.#ownerId.equals(accountId)) return Result.fail(new OwnerCannotBeMember());

    const current = this.#members.get(accountId.value);
    if (current === permission) return Result.ok();

    this.#members.set(accountId.value, permission);
    if (current === undefined) {
      this.record(MemberAddedEvent.set({ organisationId: this._id.value, accountId: accountId.value, permission }));
    } else {
      this.record(
        MemberPermissionChangedEvent.set({ organisationId: this._id.value, accountId: accountId.value, permission }),
      );
    }
    return Result.ok();
  }

  /** The owner removes a member: the account loses its permission at once. Records `MemberRemoved`. */
  removeMember({ by, accountId }: { by: Id; accountId: Id }): IResult<undefined> {
    if (!this.#ownerId.equals(by)) return Result.fail(new NotTheOwner());
    if (!this.#members.has(accountId.value)) return Result.fail(new NotAMember());

    this.#members.delete(accountId.value);
    this.record(MemberRemovedEvent.set({ organisationId: this._id.value, accountId: accountId.value }));
    return Result.ok();
  }

  get name(): OrganisationName {
    return this.#name;
  }

  get ownerId(): Id {
    return this.#ownerId;
  }

  /** The permission an account holds in this organisation, or null when it is no member (the owner is none). */
  permissionOf(accountId: Id): Permission | null {
    return this.#members.get(accountId.value) ?? null;
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.#name.value,
      ownerId: this.#ownerId.value,
      members: [...this.#members].map(([accountId, permission]) => ({ accountId, permission })),
      version: this.version,
    };
  }
}
