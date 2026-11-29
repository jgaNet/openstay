import { CommandEvent } from '@Architecture/Domain';

/** The host side asks for the verification of a listing, its documents sent (feature 106). */
export class RequestListingVerificationCommandEvent extends CommandEvent<{ listingId: string }> {}
