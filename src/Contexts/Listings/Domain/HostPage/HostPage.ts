import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { HostPageListingsPickedEvent, HostPageOpenedEvent, HostPageRenamedEvent } from './HostPageEvents';
import {
  HostPageNameTaken,
  ListingNotTheOwners,
  NotAllowedForOrganisation,
  NotYourHostPage,
  OwnerAlreadyHasHostPage,
} from './HostPageExceptions';
import { HostPageName } from './HostPageName';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** Who a page is: an account, or an organisation (the direct-channel storm). Each has one page at most. */
export interface HostPageOwner {
  kind: 'account' | 'organisation';
  id: string;
}

/** Whose a listing is, as a page asks it: its host, and the organisation it is in, if any. */
export interface OwnedListing {
  id: string;
  hostId: string;
  organisationId: string | null;
}

/** A listing as a page decides whether to show it: whose it is, its state, whether its host lists it, whether it is a home. */
export interface ShowableListing extends OwnedListing {
  status: ListingStatus | string;
  /** `false` when its host keeps it out of the search (the unlisted-listing storm). */
  listed: boolean;
  /** `true` for a unit of a hotel's room type (ADR 109): a page shows homes only, until the hot spot on hotels is decided. */
  unit: boolean;
}

export interface HostPageSnapshot {
  id: string;
  ownerKind: 'account' | 'organisation';
  ownerId: string;
  name: string;
  /** The listings its owner picked, in the order picked; null until they pick (the page then shows their listed ones). */
  picked: string[] | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * Whether a listing is the owner's: an organisation's when it is in it; an account's when it hosts it and it is in no
 * organisation. A listing moved into an organisation is the organisation's from then on, and no longer its host's own.
 */
export function belongsTo(owner: HostPageOwner, listing: OwnedListing): boolean {
  return owner.kind === 'organisation'
    ? listing.organisationId === owner.id
    : listing.organisationId === null && listing.hostId === owner.id;
}

/**
 * The listings a page shows, decided at the read (the direct-channel storm): the ones its owner picked, in the order picked, that
 * are published and still the owner's — a listing unpublished, suspended, archived or moved leaves the page by itself, and comes
 * back when it is published again under the same owner; until the owner picks, their published listings that are listed, in the
 * order given. A unit of a hotel's room type is never shown: the page shows homes only.
 */
export function listingsShownOn<T extends ShowableListing>(
  page: { owner: HostPageOwner; picked: string[] | null },
  listings: T[],
): T[] {
  const showable = (listing: T) =>
    listing.status === ListingStatus.PUBLISHED && !listing.unit && belongsTo(page.owner, listing);
  if (page.picked === null) return listings.filter(listing => showable(listing) && listing.listed);

  const byId = new Map(listings.map(listing => [listing.id, listing]));
  return page.picked.flatMap(id => {
    const listing = byId.get(id);
    return listing && showable(listing) ? [listing] : [];
  });
}

/** The facts of the collection a page's rules need, which the repository answers and the handler hands over. */
export interface HostPageCollection {
  /** Whether another page has the name asked for now. */
  nameTaken: boolean;
}

/**
 * A host's page on Port Ouvert, the direct channel beside the other platforms (the direct-channel storm): an account's or an
 * organisation's, one each, under a name unique over every page, showing the listings its owner picks. Who may change it is
 * decided here: the account it is, or the owner and the managers of its organisation, as for its listings (ADR 26, ADR 27).
 * Whether a name is taken, and whether an owner already has a page, are facts of the collection the handler asks of the
 * repository and hands over; the store holds both unique besides, so that of two writers at once the second is re-decided.
 */
export class HostPage extends AggregateRoot {
  readonly #owner: HostPageOwner;
  #name: HostPageName;
  #picked: string[] | null;

  private constructor(id: Id, owner: HostPageOwner, name: HostPageName, picked: string[] | null, version: number) {
    super(id, version);
    this.#owner = owner;
    this.#name = name;
    this.#picked = picked;
  }

  /**
   * Opens the owner's page under `name`, nothing picked yet. An account opens its own; an organisation's is opened by its
   * owner or one of its managers. An owner with a page already, and a name another page has, are refused, in that order, and
   * only to a caller who may open it. Its identity is generated here, and its opening recorded.
   */
  static openFor({
    owner,
    name,
    by,
    nameTaken,
    ownerHasPage,
  }: {
    owner: HostPageOwner;
    name: HostPageName;
    by: ListingCaller;
    ownerHasPage: boolean;
  } & HostPageCollection): IResult<HostPage> {
    if (owner.kind === 'organisation' && !by.managesOrganisation) return Result.fail(new NotAllowedForOrganisation());
    if (owner.kind === 'account' && owner.id !== by.id.value) return Result.fail(new NotYourHostPage());
    if (ownerHasPage) return Result.fail(new OwnerAlreadyHasHostPage());
    if (nameTaken) return Result.fail(new HostPageNameTaken(name.value));

    const page = new HostPage(Id.generate(), { ...owner }, name, null, 0);
    page.record(
      HostPageOpenedEvent.set({ pageId: page._id.value, ownerKind: owner.kind, ownerId: owner.id, name: name.value }),
    );
    return Result.ok(page);
  }

  /** Rebuilds a page from storage. It records nothing, and throws on corrupted data: that is a programming error, not a refusal. */
  static fromSnapshot(snapshot: HostPageSnapshot): HostPage {
    const name = HostPageName.from(snapshot.name);
    if (name.isFailure()) throw new Error(`HostPage ${snapshot.id} holds a name that is not one: ${snapshot.name}`);
    if (snapshot.ownerKind !== 'account' && snapshot.ownerKind !== 'organisation') {
      throw new Error(`HostPage ${snapshot.id} holds an owner of no kind: ${String(snapshot.ownerKind)}`);
    }
    if (snapshot.picked !== null && new Set(snapshot.picked).size !== snapshot.picked.length) {
      throw new Error(`HostPage ${snapshot.id} holds a listing twice`);
    }
    return new HostPage(
      new Id(snapshot.id),
      { kind: snapshot.ownerKind, id: snapshot.ownerId },
      name.data,
      snapshot.picked === null ? null : [...snapshot.picked],
      snapshot.version,
    );
  }

  get owner(): HostPageOwner {
    return { ...this.#owner };
  }

  get name(): HostPageName {
    return this.#name;
  }

  /** The organisation the page is, or null for an account's: who manages it is read from it. */
  get organisationId(): Id | null {
    return this.#owner.kind === 'organisation' ? new Id(this.#owner.id) : null;
  }

  /**
   * Gives the page another name; the old one is free at once, and nothing redirects from it. The same name changes nothing and
   * records nothing; a name another page has is refused, to a caller who may change the page only.
   */
  rename(by: ListingCaller, name: HostPageName, { nameTaken }: HostPageCollection): IResult<undefined> {
    if (!this.#mayBeChangedBy(by)) return Result.fail(new NotYourHostPage());
    if (name.equals(this.#name)) return Result.ok();
    if (nameTaken) return Result.fail(new HostPageNameTaken(name.value));

    const from = this.#name.value;
    this.#name = name;
    this.record(HostPageRenamedEvent.set({ pageId: this._id.value, from, to: name.value }));
    return Result.ok();
  }

  /**
   * Picks the listings the page shows, in the order given, a listing named twice kept at its first place. Each must be the
   * owner's (`listings` holds the ones that exist, whose they are as they are now); any other is refused, and nothing is picked.
   * Whether a listing is published is not asked here: it is decided at the read, where an unpublished one leaves the page by itself.
   */
  pick(by: ListingCaller, listingIds: string[], listings: OwnedListing[]): IResult<undefined> {
    if (!this.#mayBeChangedBy(by)) return Result.fail(new NotYourHostPage());

    const wanted = [...new Set(listingIds)];
    const known = new Map(listings.map(listing => [listing.id, listing]));
    const refused = wanted.filter(id => {
      const listing = known.get(id);
      return !listing || !belongsTo(this.#owner, listing);
    });
    if (refused.length > 0) return Result.fail(new ListingNotTheOwners(refused));

    this.#picked = wanted;
    this.record(HostPageListingsPickedEvent.set({ pageId: this._id.value, listingIds: [...wanted] }));
    return Result.ok();
  }

  #mayBeChangedBy(by: ListingCaller): boolean {
    return this.#owner.kind === 'organisation' ? by.managesOrganisation : by.id.value === this.#owner.id;
  }

  toSnapshot(): HostPageSnapshot {
    return {
      id: this._id.value,
      ownerKind: this.#owner.kind,
      ownerId: this.#owner.id,
      name: this.#name.value,
      picked: this.#picked === null ? null : [...this.#picked],
      version: this.version,
    };
  }
}
