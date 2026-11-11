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

/**
 * An administrator's decision, announced to Backoffice, which keeps the audit log (request 67). One is published for each
 * decision, with the state it changes, by the context that took it: Accounts for an account suspended or reinstated, and
 * Moderation and Listings for theirs (they import this same class, not a copy). Fields:
 * - `action`: what was decided (`account-suspended`, `account-reinstated`, `report-dismissed`, `report-upheld`, `listing-reinstated`, ...);
 * - `subjectId`: the id of the thing it is about (the account, the listing, the reported message or review);
 * - `adminId`: the id of the administrator who decided;
 * - `note`: the reason or note as the administrator gave it, or null for a decision that takes none;
 * - `at`: when it was decided, as an ISO-8601 string.
 */
export class AdministratorDecidedIntegrationEvent extends IntegrationEvent<{
  action: string;
  subjectId: string;
  adminId: string;
  note: string | null;
  at: string;
}> {}
