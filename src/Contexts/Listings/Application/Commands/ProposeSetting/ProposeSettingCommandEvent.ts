import { CommandEvent } from '@Architecture/Domain';

/** Asks for a setting the list lacks to be proposed for the host's listing, in the host's words and a family (ADR 124). */
export class ProposeSettingCommandEvent extends CommandEvent<{ listingId: string; wording: string; family: string }> {}
