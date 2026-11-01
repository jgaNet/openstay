import { CommandEvent } from '@Architecture/Domain';

/** A host declares the tourist tax of one of its listings, per guest and per night, in cents. */
export class DeclareTouristTaxCommandEvent extends CommandEvent<{ id: string; perGuestPerNight: number }> {}
