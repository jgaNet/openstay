import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An administrator marked a host's account as a demo account: every listing of the host, those it has and those it will have, is an
 * example — found in search, marked as one, and quoted, held or booked by nobody. Published by Accounts for Booking, which keeps the
 * demo hosts as it keeps the suspended ones. `accountId` is the id of the account marked.
 */
export class AccountMarkedAsDemoIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}

/**
 * An administrator removed the demo mark of an account: its listings are quoted, held and booked again. Published by Accounts for
 * Booking. `accountId` is the id of the account unmarked.
 */
export class AccountUnmarkedAsDemoIntegrationEvent extends IntegrationEvent<{ accountId: string }> {}
