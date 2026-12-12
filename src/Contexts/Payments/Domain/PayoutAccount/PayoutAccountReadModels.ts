import { PayoutAccountStatus, PayoutSchedule, Weekday } from './DTOs';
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

/**
 * The session of the Payouts page, as the page reads it (the payouts-page storm): the provider's embedded components, with the
 * publishable key and the single-use client secret that load them and the components it may show; or the provider's onboarding link.
 */
export type PayoutSessionView =
  | { kind: 'embedded'; publishableKey: string; clientSecret: string; expiresAt: string; components: string[] }
  | { kind: 'link'; url: string };

/** How a host is paid, as a host reads it: `weekday` is null for a daily schedule (ADR 49). */
export interface PayoutScheduleView {
  schedule: PayoutSchedule;
  weekday: Weekday | null;
}

/** The schedule of an account, as a command answers it and a query reads it. */
export function toPayoutScheduleView(account: PayoutAccount): PayoutScheduleView {
  return { schedule: account.schedule, weekday: account.weekday };
}

/** The schedule a host has until they choose one: paid per booking (ADR 49). */
export const DEFAULT_PAYOUT_SCHEDULE: PayoutScheduleView = { schedule: 'daily', weekday: null };
