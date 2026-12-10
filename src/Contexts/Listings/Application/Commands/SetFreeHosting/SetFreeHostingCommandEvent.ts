import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the host's listing to be hosted for free (`free: true`, with the longest stay it takes, 3 nights when none is given)
 * or let again for a price (`free: false`); `cardRequired` asks the traveller for a card verified at the provider, never charged.
 * A length out of 1 to 14 nights is refused by the domain (the free-hosting storm).
 */
export class SetFreeHostingCommandEvent extends CommandEvent<{
  listingId: string;
  free: boolean;
  maxNights?: unknown;
  cardRequired?: boolean;
}> {}
