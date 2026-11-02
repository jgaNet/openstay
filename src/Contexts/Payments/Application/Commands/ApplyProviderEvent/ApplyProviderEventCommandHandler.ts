import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';

/**
 * The provider's word, believed. An account.updated sets the status of the account it names, if OpenStay has it; an event
 * of another kind, or about an account OpenStay does not know, is ignored, and ignoring is a success: the provider is told
 * it was handled and does not send it again.
 */
export class ApplyProviderEventCommandHandler extends CommandHandler<ApplyProviderEventEventCommandEvent> {
  constructor(private accounts: IPayoutAccounts) {
    super();
  }

  async execute(
    { payload }: ApplyProviderEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (payload.type !== 'account.updated') return Result.ok();

    const data = payload.data ?? {};
    const account = await this.accounts.findByProvider({
      providerAccountId: typeof data.id === 'string' ? data.id : undefined,
      reference: typeof data.reference === 'string' ? data.reference : undefined,
    });
    if (!account) return Result.ok();

    const applied = account.applyProviderStatus({ status: String(data.status), at: payload.created });
    if (applied.isFailure()) return applied;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(account, context);

    return Result.ok();
  }
}
