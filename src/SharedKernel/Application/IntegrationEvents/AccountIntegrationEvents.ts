import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An account closed itself: its email and password are gone, and it can no longer sign in. Published by Accounts in its own
 * words, for Listings (which archives the host's listings and forgets the traveller's favourites) and for Booking (which
 * releases the traveller's holds and shows no contact of a closed account) (ADR 52).
 */
export class AccountClosedIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}
