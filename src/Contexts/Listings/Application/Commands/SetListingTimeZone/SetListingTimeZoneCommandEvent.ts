import { CommandEvent } from '@Architecture/Domain';

/** Asks for the time zone a listing's times are read in (its arrival hour), by its name in the tz database. */
export class SetListingTimeZoneCommandEvent extends CommandEvent<{ listingId: string; timeZone: string }> {}
