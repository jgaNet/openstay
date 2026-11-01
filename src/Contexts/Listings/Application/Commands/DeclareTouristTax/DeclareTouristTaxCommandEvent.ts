import { CommandEvent } from '@Architecture/Domain';

export interface DeclareTouristTaxPayload {
  listingId: string;
  perGuestPerNight: number;
}

/** A signed-in host declares the city's tourist tax of one of their listings, in cents per guest and per night. */
export class DeclareTouristTaxCommandEvent extends CommandEvent<DeclareTouristTaxPayload> {}
