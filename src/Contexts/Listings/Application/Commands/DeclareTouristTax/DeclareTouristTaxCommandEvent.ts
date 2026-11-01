import { CommandEvent } from '@Architecture/Domain';

/** The host declares the city's tourist tax on the listing, per guest and per night, in cents. */
export class DeclareTouristTaxCommandEvent extends CommandEvent<{ listingId: string; perGuestPerNight: number }> {}
