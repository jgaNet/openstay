import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountMarkedAsTesterIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountTesterIntegrationEvents';

import { AccountMarkedAsTesterEvent } from '@Contexts/Accounts/Domain/Account/AccountTester';

/**
 * Translates the fact an account records when an administrator marks it as a test account into Accounts' published language:
 * Booking hears it and keeps the account's listings, and its bookings, among test accounts only (ADR 212). Durable with the mark.
 */
export class AccountMarkedAsTesterHandler extends EventHandler<AccountMarkedAsTesterEvent> {
  async execute(event: AccountMarkedAsTesterEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(AccountMarkedAsTesterIntegrationEvent.set({ accountId: event.payload.accountId }), context);
    return Result.ok();
  }
}
