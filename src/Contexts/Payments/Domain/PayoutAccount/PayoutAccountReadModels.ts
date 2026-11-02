import { PayoutAccountStatus } from './DTOs';
import { PayoutAccount } from './PayoutAccount';

/** A host's payout account as a screen reads it: what the host needs to finish the onboarding, and where it stands. */
export interface PayoutAccountView {
  id: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
}

/** The view of an account, as a command answers it and a query reads it. */
export function toPayoutAccountView(account: PayoutAccount): PayoutAccountView {
  return { id: account.toSnapshot().id, status: account.status, onboardingUrl: account.onboardingUrl };
}
