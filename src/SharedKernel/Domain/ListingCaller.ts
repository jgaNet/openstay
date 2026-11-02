import { Id } from '@Architecture/Domain';

/**
 * Who acts on a listing for its host: the account, and whether it manages the listing's organisation, as its owner or as
 * one of its managers. The host of a listing is the one account the listing names; a manager acts for that host only
 * through the organisation the listing is in, and a viewer acts on nothing. The contexts that decide on a listing read
 * `managesOrganisation` from Accounts when the command runs, never from a cache (docs/adr/0027-collaborators-are-read-when-the-command-runs.md).
 */
export interface ListingCaller {
  readonly id: Id;
  readonly managesOrganisation: boolean;
}
