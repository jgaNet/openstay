import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An account closed itself: its email and password are gone, and it can no longer sign in. Published by Accounts in its own
 * words, for Listings (which archives the host's listings and forgets the traveller's favourites) and for Booking (which
 * releases the traveller's holds and shows no contact of a closed account) (ADR 52).
 */
export class AccountClosedIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}

/**
 * An administrator suspended an account: it can no longer sign in, and its listings leave search (request 66). Published by
 * Accounts for Booking, which keeps the host's listings out of search and cancels its stays to come by the platform. `accountId`
 * is the id of the suspended account.
 */
export class AccountSuspendedIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}

/**
 * An administrator reinstated a suspended account: it signs in again and its published listings are found and booked again
 * (request 66). Published by Accounts for Booking. `accountId` is the id of the reinstated account.
 */
export class AccountReinstatedIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}
