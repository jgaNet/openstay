import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An account was marked as a test account (ADR 212): its listings, if it hosts, are test listings, found, read and booked by test
 * accounts only, and it finds and books those and nothing else. Published by Accounts for Booking, which keeps the test accounts as it
 * keeps the demo hosts. `accountId` is the id of the account marked.
 */
export class AccountMarkedAsTesterIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}

/** The test mark of an account was removed: it is an ordinary account again. Published by Accounts for Booking. */
export class AccountUnmarkedAsTesterIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}
