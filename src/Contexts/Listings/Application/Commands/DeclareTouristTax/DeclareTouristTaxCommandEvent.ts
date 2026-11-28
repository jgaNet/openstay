import { CommandEvent } from '@Architecture/Domain';

/** Asks for the city's tourist tax of the host's listing to be `perGuestPerNight` cents, per guest and per night. */
export class DeclareTouristTaxCommandEvent extends CommandEvent<{ listingId: string; perGuestPerNight: number }> {}
