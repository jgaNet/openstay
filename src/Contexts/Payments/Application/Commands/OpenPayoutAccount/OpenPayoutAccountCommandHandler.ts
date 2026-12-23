import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import {
  askOnboardingLink,
  needsOnboardingLink,
  payoutAccountKey,
  withOnboardingLink,
} from '@Contexts/Payments/Application/PayoutAccount/OnboardingLink';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider, ProviderAccount } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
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
 *
 * The provider is asked before the transaction opens (ADR 205), for a signed-in host only: `ask()` reads the host's account and asks
 * for what it would need — the account opened, or a new link for the pending account it has. The transaction reads the account again
 * and decides again: an account that is not pending is answered as it is, whatever was asked; an answer that is not for what it finds
 * now — an account opened meanwhile by another request, a link asked for another account — is a conflict, and the command is decided
 * again or tried again by its client, which asks again. Asking again is safe: the host's key gives the first account again.
 */
export class OpenPayoutAccountCommandHandler extends CommandHandler<OpenPayoutAccountCommandEvent> {
  constructor(
    private readonly accounts: IPayoutAccountRepository,
    private readonly hosts: IHosts,
    private readonly provider: IPaymentProvider,
  ) {
    super();
  }

  /** The account opened for a host who has none, or a new link for the pending account a host has; nothing for anyone else. */
  protected override async ask(_: OpenPayoutAccountCommandEvent, context: ExecutionContext): Promise<IResult<Asked>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.ok(NOTHING_ASKED);
    if (!(await this.hosts.isHost(hostId.data.value))) return Result.ok(NOTHING_ASKED);

    const existing = await this.accounts.findByHost(hostId.data.value);
    if (!existing) {
      const answer = await this.provider.openAccount({
        reference: hostId.data.value,
        idempotencyKey: payoutAccountKey(hostId.data.value),
      });
      return Result.ok({ asked: 'account', answer });
    }
    if (!needsOnboardingLink(existing.status)) return Result.ok(NOTHING_ASKED);
    const { providerAccountId } = existing;
    const answer = await askOnboardingLink({ providerAccountId, hostId: existing.hostId }, this.provider);
    return Result.ok({ asked: 'link', providerAccountId, answer });
  }

  async execute(event: OpenPayoutAccountCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const existing = await this.accounts.findByHost(hostId.data.value);
    if (existing && !needsOnboardingLink(existing.status)) return Result.ok(toPayoutAccountView(existing));

    const asked = await this.answerOf<Asked>(event, context);
    if (asked.isFailure()) return asked;

    if (existing) {
      // The link answered is for this very account, or the account changed since the provider was asked: decided again.
      if (asked.data.asked !== 'link' || asked.data.providerAccountId !== existing.providerAccountId) return changed();
      return withOnboardingLink(toPayoutAccountView(existing), asked.data.answer);
    }

    if (asked.data.asked !== 'account') return changed();
    const opened = asked.data.answer;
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

/** What was asked of the provider before the transaction opened, and what it answered. */
type Asked =
  | { asked: 'nothing' }
  | { asked: 'account'; answer: IResult<ProviderAccount> }
  | { asked: 'link'; providerAccountId: string; answer: IResult<string> };

const NOTHING_ASKED: Asked = { asked: 'nothing' };

/** The host's account is not what it was when the provider was asked: the command is decided again on what it is now. */
function changed(): IResult<never> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payout account changed since the provider was asked'),
  );
}
