import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { OrganisationMemberSnapshot, OrganisationSnapshot } from '@Contexts/Accounts/Domain/Organisation/DTOs';
import { OrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationName';
import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';
import {
  NotAMember,
  NotTheOwnerOfOrganisation,
  OwnerIsNoMember,
} from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';
import {
  MemberAddedEvent,
  MemberPermissionChangedEvent,
  MemberRemovedEvent,
  OrganisationCreatedEvent,
} from '@Contexts/Accounts/Domain/Organisation/Events/OrganisationEvents';

/**
 * An organisation: a company a host lets places as, with the host who created it as its owner. Its members are the accounts
 * its owner brought in, each as a manager or a viewer (docs/adr/0025-collaborators-and-permissions.md). The listings it
 * holds are Listings' fact, kept here as a read model of what Listings tells it (docs/adr/0024-organisations-and-the-listings-they-hold.md).
 */
export class Organisation extends AggregateRoot {
  readonly #name: OrganisationName;
  readonly #ownerId: string;
  readonly #createdAt: Date;
  #listingIds: string[];
  #members: OrganisationMemberSnapshot[];

  private constructor({
    id,
    version,
    name,
    ownerId,
    createdAt,
    listingIds,
    members,
  }: {
    id: Id;
    version: number;
    name: OrganisationName;
    ownerId: string;
    createdAt: Date;
    listingIds: string[];
    members: OrganisationMemberSnapshot[];
  }) {
    super(id, version);
    this.#name = name;
    this.#ownerId = ownerId;
    this.#createdAt = createdAt;
    this.#listingIds = listingIds;
    this.#members = members;
  }

  /** A new organisation, registered: its Id is generated here, and its creation is recorded with its owner. */
  static register({
    ownerId,
    name,
    at = new Date(),
  }: {
    ownerId: string;
    name: OrganisationName;
    at?: Date;
  }): Organisation {
    const organisation = new Organisation({
      id: Id.generate(),
      version: 0,
      name,
      ownerId,
      createdAt: at,
      listingIds: [],
      members: [],
    });
    organisation.record(OrganisationCreatedEvent.set({ organisationId: organisation._id.value, ownerId }));
    return organisation;
  }

  /** Rebuilds an organisation from storage. Records nothing; corrupted data is a programming error, so it throws. */
  static fromSnapshot(snapshot: OrganisationSnapshot): Organisation {
    const name = OrganisationName.from(snapshot.name);
    if (name.isFailure()) throw new Error(`The stored organisation ${snapshot.id} is corrupted`);

    return new Organisation({
      id: new Id(snapshot.id),
      version: snapshot.version,
      name: name.data,
      ownerId: snapshot.ownerId,
      createdAt: new Date(snapshot.createdAt),
      listingIds: [...snapshot.listingIds],
      members: snapshot.members.map(member => ({ ...member })),
    });
  }

  toSnapshot(): OrganisationSnapshot {
    return {
      id: this._id.value,
      name: this.#name.value,
      ownerId: this.#ownerId,
      createdAt: this.#createdAt.toISOString(),
      listingIds: [...this.#listingIds],
      members: this.#members.map(member => ({ ...member })),
      version: this.version,
    };
  }

  /** Whether an account may read the organisation: its owner, and each of its members. */
  seenBy(accountId: string): boolean {
    return accountId === this.#ownerId || this.permissionOf(accountId) !== undefined;
  }

  /** The permission an account holds here, or undefined when it is not a member. The owner is never a member. */
  permissionOf(accountId: string): OrganisationPermission | undefined {
    return this.#members.find(member => member.accountId === accountId)?.permission;
  }

  /**
   * The owner brings an account in as a manager or a viewer. An account already a member gets the permission named, which
   * is recorded as a change, not as a second membership. The owner cannot be added: the owner is no member.
   */
  addMember({
    by,
    accountId,
    permission,
  }: {
    by: string;
    accountId: string;
    permission: OrganisationPermission;
  }): IResult {
    const owned = this.requireOwner(by);
    if (owned.isFailure()) return owned;
    if (accountId === this.#ownerId) return Result.fail(new OwnerIsNoMember({ organisationId: this._id.value }));

    const member = this.#members.find(candidate => candidate.accountId === accountId);
    if (!member) {
      this.#members.push({ accountId, permission });
      this.record(MemberAddedEvent.set({ organisationId: this._id.value, accountId, permission }));
    } else if (member.permission !== permission) {
      member.permission = permission;
      this.record(MemberPermissionChangedEvent.set({ organisationId: this._id.value, accountId, permission }));
    }
    return Result.ok();
  }

  /** The owner removes a member: what it had on the organisation's listings is lost with it, at once. */
  removeMember({ by, accountId }: { by: string; accountId: string }): IResult {
    const owned = this.requireOwner(by);
    if (owned.isFailure()) return owned;

    const index = this.#members.findIndex(member => member.accountId === accountId);
    if (index === -1) return Result.fail(new NotAMember({ organisationId: this._id.value, accountId }));

    this.#members.splice(index, 1);
    this.record(MemberRemovedEvent.set({ organisationId: this._id.value, accountId }));
    return Result.ok();
  }

  /**
   * Holds a listing Listings says was moved into this organisation. A listing already held is held once. It records
   * nothing: the fact is Listings', and this is the copy of it that screens read.
   */
  attachListing(listingId: string): void {
    if (!this.#listingIds.includes(listingId)) this.#listingIds.push(listingId);
  }

  private requireOwner(by: string): IResult {
    if (by !== this.#ownerId) {
      return Result.fail(new NotTheOwnerOfOrganisation({ organisationId: this._id.value }));
    }
    return Result.ok();
  }
}
