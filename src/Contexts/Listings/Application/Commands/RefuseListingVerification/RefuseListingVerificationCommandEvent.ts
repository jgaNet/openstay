import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing's verification request to be refused: an administrator read the documents and says why (feature 106). */
export class RefuseListingVerificationCommandEvent extends CommandEvent<{ listingId: string; reason: string }> {}
