import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * The provider's word becomes what OpenStay believes about payout accounts: `account.updated` sets the status of the payout
 * account it names. Any other event, an account nobody here opened and a body that does not say what it must are ignored,
 * not refused: the provider is told it was handled, and sends nothing again. A payment's events go to their own command
 * (ApplyProviderPaymentEvent), so that each command records the facts of its own aggregate.
 */
export class ApplyProviderEventCommandHandler extends CommandHandler<ApplyProviderEventEventCommandEvent> {
  constructor(private readonly accounts: IPayoutAccountRepository) {
    super();
  }

  async execute(event: ApplyProviderEventEventCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { type, created, data } = event.payload;
    if (type !== 'account.updated' || typeof data !== 'object' || data === null) return Result.ok();

    const { id, status } = data as { id?: unknown; status?: unknown };
    if (typeof id !== 'string' || typeof status !== 'string') return Result.ok();

    const account = await this.accounts.findByProviderAccount(id);
    if (!account) return Result.ok();

    const told = account.providerSays(status, typeof created === 'number' ? created : null);
    if (told.isFailure()) return told;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
