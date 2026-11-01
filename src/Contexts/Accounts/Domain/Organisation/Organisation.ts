import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  MemberAddedEvent,
  MemberPermissionChangedEvent,
  MemberRemovedEvent,
  OrganisationCreatedEvent,
} from '@Contexts/Accounts/Domain/Organisation/Events/OrganisationEvents';
import {
  NotAMember,
  NotTheOrganisationOwner,
  OwnerCannotBeMember,
} from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';

/** One member of an organisation: the account, and what it may do on the organisation's listings (ADR 28). */
export interface OrganisationMember {
  accountId: string;
  permission: OrganisationPermission;
}

/** What the database holds of an organisation, as it was last written. */
export interface OrganisationSnapshot {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  version: number;
  members: OrganisationMember[];
}

/**
 * A company a host lets places as. Its owner is the host who created it, and only its owner brings in or removes its members;
 * a member acts on the organisation's listings as far as its permission says. The aggregate generates its own identity and
 * records its creation; the time is a parameter, so the same input gives the same organisation.
 */
export class Organisation extends AggregateRoot {
  readonly ownerId: string;
  readonly createdAt: string;
  #name: OrganisationName;
  #members: Map<string, OrganisationPermission>;

  private constructor(
    id: Id,
    name: OrganisationName,
    ownerId: string,
    createdAt: string,
    version: number,
    members: OrganisationMember[],
  ) {
    super(id, version);
    this.#name = name;
    this.ownerId = ownerId;
    this.createdAt = createdAt;
    this.#members = new Map(members.map(member => [member.accountId, member.permission]));
  }

  get name(): string {
    return this.#name.text;
  }

  /** The members, in the order they were brought in. */
  get members(): OrganisationMember[] {
    return [...this.#members].map(([accountId, permission]) => ({ accountId, permission }));
  }

  /** The permission an account holds as a member: none for an owner, a stranger or anyone who was removed. */
  permissionOf(accountId: string): OrganisationPermission | null {
    return this.#members.get(accountId) ?? null;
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

    const organisation = new Organisation(Id.generate(), parsed.data, ownerId, createdAt, 0, []);
    organisation.record(OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId }));
    return Result.ok(organisation);
  }

  /**
   * The owner brings an account into the organisation as a manager or a viewer. An account already a member gets its permission
   * changed, and the same permission again changes nothing. The owner is no member, so it cannot be brought in.
   */
  addMember({
    actorId,
    accountId,
    permission,
  }: {
    actorId: string;
    accountId: string;
    permission: OrganisationPermission;
  }): IResult<unknown> {
    if (actorId !== this.ownerId) return Result.fail(new NotTheOrganisationOwner());
    if (accountId === this.ownerId) return Result.fail(new OwnerCannotBeMember());

    const current = this.#members.get(accountId);
    if (current === permission) return Result.ok();

    this.#members.set(accountId, permission);
    const fact = { organisationId: this._id.value, accountId, permission };
    if (current === undefined) this.record(MemberAddedEvent.set(fact));
    else this.record(MemberPermissionChangedEvent.set(fact));
    return Result.ok();
  }

  /** The owner removes a member: what the member held in the organisation is gone at once. A stranger is refused as not a member. */
  removeMember({ actorId, accountId }: { actorId: string; accountId: string }): IResult<unknown> {
    if (actorId !== this.ownerId) return Result.fail(new NotTheOrganisationOwner());
    if (!this.#members.has(accountId)) return Result.fail(new NotAMember());

    this.#members.delete(accountId);
    this.record(MemberRemovedEvent.set({ organisationId: this._id.value, accountId }));
    return Result.ok();
  }

  /** Rebuilds an organisation from storage: records nothing, and corrupted storage is a programming error, not a refusal. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.create(snapshot.name);
    if (name.isFailure()) throw new Error(`Corrupted name of organisation ${snapshot.id}`);

    return new Organisation(
      new Id(snapshot.id),
      name.data,
      snapshot.ownerId,
      snapshot.createdAt,
      snapshot.version,
      snapshot.members,
    );
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.name,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      version: this.version,
      members: this.members,
    };
  }
}
