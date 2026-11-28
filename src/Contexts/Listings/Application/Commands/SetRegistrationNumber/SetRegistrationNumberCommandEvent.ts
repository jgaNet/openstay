import { CommandEvent } from '@Architecture/Domain';

/** Asks for the listing to carry the registration number the host was given by the town hall. */
export class SetRegistrationNumberCommandEvent extends CommandEvent<{ listingId: string; number: string }> {}
