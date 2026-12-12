import { Exception } from '@Architecture/Domain';

/**
 * A page's name is 3 to 40 characters of lower-case letters a to z, digits and hyphens, neither starting nor ending with a hyphen
 * (the direct-channel storm). `mine` is not a name: it is the address of the caller's own pages.
 */
export class InvalidHostPageName extends Exception {
  constructor(name: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidHostPageName',
      message:
        'A page name has 3 to 40 characters: lower-case letters a to z, digits and hyphens, neither first nor last a hyphen; "mine" is not one',
      context: { name: String(name) },
    });
  }
}

/** A page's name is unique over every page, an account's or an organisation's alike. */
export class HostPageNameTaken extends Exception {
  constructor(name: string) {
    super({
      service: 'Listings',
      type: 'HostPageNameTaken',
      message: 'Another page already has this name',
      context: { name },
    });
  }
}

/** An account, or an organisation, has one page at most. */
export class OwnerAlreadyHasHostPage extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'OwnerAlreadyHasHostPage',
      message: 'This account or this organisation already has a page',
    });
  }
}

/** An organisation's page is opened and changed by its owner and its managers, as its listings are; a viewer or a stranger is refused. */
export class NotAllowedForOrganisation extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NotAllowedForOrganisation',
      message: 'Only the owner and the managers of an organisation act on its page',
    });
  }
}

/** A page is changed by its owner: the account it is, or the owner and the managers of its organisation. */
export class NotYourHostPage extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NotYourHostPage',
      message: 'Only the account the page is, or the owner and the managers of its organisation, change it',
    });
  }
}

/** A page shows its owner's listings only: an account's own, or its organisation's. */
export class ListingNotTheOwners extends Exception {
  constructor(listingIds: string[]) {
    super({
      service: 'Listings',
      type: 'ListingNotTheOwners',
      message: "A page shows its owner's listings only",
      context: { listingIds: listingIds.join(',') },
    });
  }
}
