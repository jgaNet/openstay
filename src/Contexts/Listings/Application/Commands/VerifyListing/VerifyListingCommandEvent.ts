import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be verified: an administrator checked it is where it says it is, and says what was checked. */
export class VerifyListingCommandEvent extends CommandEvent<{ listingId: string; note: string }> {}
