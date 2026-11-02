/** The status the provider gives an account: `pending` until it says `enabled` or `disabled`. */
export const PAYOUT_ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'] as const;

export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

export function isPayoutAccountStatus(value: unknown): value is PayoutAccountStatus {
  return typeof value === 'string' && (PAYOUT_ACCOUNT_STATUSES as readonly string[]).includes(value);
}

/** A payout account as it is kept: the provider's account id and onboarding link are fixed when it is opened; only its status changes. */
export interface PayoutAccountSnapshot {
  id: string;
  hostId: string;
  providerAccountId: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
  version: number;
}
