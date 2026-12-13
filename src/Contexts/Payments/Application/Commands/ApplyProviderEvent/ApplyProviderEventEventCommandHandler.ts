import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';
import { isPayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { ApplyProviderEventEventCommandEvent } from './ApplyProviderEventEventCommandEvent';

/**
 * Applies a webhook of the provider, once. An event applied before is nothing new. An `account.updated` moves the payout
 * account it is about to the status the provider names; every other event, and one about an account Port Ouvert does not
 * know, says nothing Port Ouvert keeps, and is answered as applied all the same. The event is recorded in the transaction that
 * applies it, so a failure leaves nothing applied and the provider sends the event again (docs/adr/0031, ADR 29).
 */
export class ApplyProviderEventEventCommandHandler extends CommandHandler<ApplyProviderEventEventCommandEvent> {
  /** The provider's webhook reaches it, and nobody signs in there; the signature is checked first (docs/adr/0053). */
  static readonly anonymous = true;

  constructor(
    private readonly accounts: IPayoutAccountRepository,
    private readonly events: IProviderEvents,
  ) {
    super();
  }

  async execute(
    { payload }: ApplyProviderEventEventCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    if (await this.events.has(payload.id)) return Result.ok();

    if (payload.type === 'account.updated') {
      const { id, status } = payload.data;
      if (typeof id === 'string' && isPayoutAccountStatus(status)) {
        const account = await this.accounts.findByProviderAccountId(id);
        if (account) {
          account.receiveProviderStatus(status);
          const saved = await this.accounts.save(account);
          if (saved.isFailure()) return saved;
          this.publishDomainEvents(account, context);
        }
      }
    }

    await this.events.record(payload.id);
    return Result.ok();
  }
}
