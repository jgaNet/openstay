/** A host's payout account, as the host reads it. */
export interface PayoutAccountView {
  id: string;
  status: string;
  onboardingUrl: string;
}

/** How a host is paid: `daily` (per booking) or `weekly`, on `weekday` (null for daily). */
export interface PayoutScheduleView {
  schedule: 'daily' | 'weekly';
  weekday: string | null;
}
