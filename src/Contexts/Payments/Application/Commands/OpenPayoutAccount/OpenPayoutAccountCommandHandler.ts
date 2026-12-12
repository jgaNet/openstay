import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import {
  payoutAccountKey,
  withCurrentOnboardingLink,
} from '@Contexts/Payments/Application/PayoutAccount/OnboardingLink';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { toPayoutAccountView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

import { OpenPayoutAccountCommandEvent } from './OpenPayoutAccountCommandEvent';

/**
 * Opens the signed-in host's payout account with the provider, once: a host who has one gets it back, with no second call to
 * the provider. The host's id is the reference and the idempotency key, so a retry after a crash finds the provider's first
 * account (docs/adr/0031). The answer is the account's id, status and onboarding link; a host who asks again while the account is
 * pending gets a new link, since the provider's serves once and expires within minutes.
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
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const existing = await this.accounts.findByHost(hostId.data.value);
    if (existing) {
      return withCurrentOnboardingLink(
        toPayoutAccountView(existing),
        { providerAccountId: existing.providerAccountId, hostId: existing.hostId },
        this.provider,
      );
    }

    const opened = await this.provider.openAccount({
      reference: hostId.data.value,
      idempotencyKey: payoutAccountKey(hostId.data.value),
    });
    if (opened.isFailure()) return opened;

    const account = PayoutAccount.create({
      hostId: hostId.data.value,
      providerAccountId: opened.data.id,
      status: opened.data.status,
      onboardingUrl: opened.data.onboardingUrl,
    });
    if (account.isFailure()) return account;

    const saved = await this.accounts.save(account.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account.data, context);
    return Result.ok(toPayoutAccountView(account.data));
  }
}
