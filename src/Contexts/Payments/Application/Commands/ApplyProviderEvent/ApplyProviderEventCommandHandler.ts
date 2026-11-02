import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's word about an account, believed and applied once (ADR 31, ADR 32). An account.updated sets the status of the account it
 * names, if OpenStay has it; an event of another kind, or about an account OpenStay does not know, is ignored, and ignoring is a success:
 * the provider is told it was handled and does not send it again. Each event's id is kept in the transaction that applies it.
 */
export class ApplyProviderEventCommandHandler extends CommandHandler<ApplyProviderEventEventCommandEvent> {
  constructor(
    private accounts: IPayoutAccounts,
    private events: IProviderEvents,
  ) {
    super();
  }

  async execute(
    { payload }: ApplyProviderEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (await this.events.recorded(payload.id)) return Result.ok();

    if (payload.type === 'account.updated') {
      const applied = await this.applyAccount(payload, context);
      if (applied.isFailure()) return applied;
    }

    return this.events.record(payload.id, payload.type);
  }

  private async applyAccount(
    payload: ApplyProviderEventEventCommandEvent['payload'],
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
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
