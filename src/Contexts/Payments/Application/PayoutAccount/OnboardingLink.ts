import { IResult, Result } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PayoutAccountView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';

/** The key a host's account is opened under at the provider: the host's id, so that a retry finds the first account (ADR 31). */
export function payoutAccountKey(hostId: string): string {
  return `payout-account:${hostId}`;
}

/**
 * The account as the host reads it, with a link they can follow now. The provider's onboarding link serves once and lives minutes
 * (Stripe's Account Link, ADR 147), so the one stored when the account was opened is dead by the time a host comes back to it: a pending
 * account is answered with a new one, asked of the provider each time. An enabled or disabled account has nothing to complete, and
 * is answered as it is stored. A provider that cannot give a link is the read's refusal: a dead link would only send the host to an
 * error page.
 */
export async function withCurrentOnboardingLink(
  view: PayoutAccountView,
  { providerAccountId, hostId }: { providerAccountId: string; hostId: string },
  provider: IPaymentProvider,
): Promise<IResult<PayoutAccountView>> {
  if (view.status !== 'pending') return Result.ok(view);
  const link = await provider.onboardingLink({
    account: providerAccountId,
    reference: hostId,
    idempotencyKey: payoutAccountKey(hostId),
  });
  if (link.isFailure()) return Result.fail(link.error);
  return Result.ok({ ...view, onboardingUrl: link.data });
}
