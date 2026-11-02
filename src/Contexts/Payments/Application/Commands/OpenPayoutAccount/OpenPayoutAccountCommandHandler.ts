import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PayoutAccountView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * A host opens their payout account with the provider, or is given the one already open: asking again never opens a
 * second. An account that is not a host is refused. The provider is asked with the host as the reference and as the
 * idempotency key, so that even two requests at once get the one account.
 */
export class OpenPayoutAccountCommandHandler extends CommandHandler<OpenPayoutAccountCommandEvent> {
  constructor(
    private readonly accounts: IPayoutAccountRepository,
    private readonly hosts: IHosts,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(_: OpenPayoutAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const hostId = caller.data.value;
    if (!(await this.hosts.isHost(hostId))) return Result.fail(new NotAHost());

    const existing = await this.accounts.findByHost(hostId);
    if (existing) return Result.ok(viewOf(existing));

    const opened = await this.provider.openAccount({ reference: hostId, idempotencyKey: `payout-account:${hostId}` });
    if (opened.isFailure()) return opened;

    const account = PayoutAccount.open({ hostId, ...opened.data });
    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok(viewOf(account));
  }
}

function viewOf(account: PayoutAccount): PayoutAccountView {
  const { id, status, onboardingUrl } = account.toSnapshot();
  return { id, status, onboardingUrl };
}
