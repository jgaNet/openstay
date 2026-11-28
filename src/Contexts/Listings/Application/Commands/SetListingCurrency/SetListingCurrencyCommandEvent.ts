import { CommandEvent } from '@Architecture/Domain';

/** Asks for the listing to be priced in another currency: its host's to set, or a manager's of its organisation (ADR 86). */
export class SetListingCurrencyCommandEvent extends CommandEvent<{ listingId: string; currency: string }> {}
