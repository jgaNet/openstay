import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';

/** A host's payout account as their screen shows it: the provider's id, its status, and where to finish onboarding. */
export interface PayoutAccountReadModel {
  id: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
}
