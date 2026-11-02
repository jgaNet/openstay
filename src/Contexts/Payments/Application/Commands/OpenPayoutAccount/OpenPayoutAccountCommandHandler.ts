import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/**
 * A host opens their payout account with the provider. The account they already have is given back, without asking the
 * provider; otherwise the provider is asked under a key of the host's own, so that two asks at once get one account. Answers
 * the account: its id, its status and the onboarding url, as the provider gave them.
 */
export class OpenPayoutAccountCommandHandler extends CommandHandler<OpenPayoutAccountCommandEvent> {
  constructor(
    private accounts: IPayoutAccounts,
    private hosts: IHosts,
    private provider: IPaymentProvider,
  ) {
    super();
  }

  async execute(_: OpenPayoutAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;
    const host = caller.data.value;

    if (!(await this.hosts.isHost(host))) return Result.fail(new NotAHost());

    const existing = await this.accounts.load(host);
    if (existing) return Result.ok(shown(existing));

    const opened = await this.provider.openAccount({ reference: host, idempotencyKey: `payout-account:${host}` });
    if (opened.isFailure()) return opened;

    const account = PayoutAccount.open({
      hostId: host,
      providerAccountId: opened.data.id,
      onboardingUrl: opened.data.onboardingUrl,
      status: opened.data.status,
    });
    if (account.isFailure()) return account;

    const saved = await this.accounts.save(account.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(account.data, context);

    return Result.ok(shown(account.data));
  }
}

function shown(account: PayoutAccount): PayoutAccountReadModel {
  return { id: account.providerAccountId, status: account.status, onboardingUrl: account.onboardingUrl };
}
