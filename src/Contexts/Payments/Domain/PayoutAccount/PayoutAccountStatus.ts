/** What the provider says an account is: pending until it says enabled or disabled. Nobody else decides. */
export enum PayoutAccountStatus {
  PENDING = 'pending',
  ENABLED = 'enabled',
  DISABLED = 'disabled',
}

export function isPayoutAccountStatus(value: unknown): value is PayoutAccountStatus {
  return Object.values(PayoutAccountStatus).includes(value as PayoutAccountStatus);
}
