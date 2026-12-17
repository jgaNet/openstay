import { HostDebtView } from '@Contexts/Payments/Domain/HostDebt/HostDebtReadModels';
import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';

/** The payouts as read models, for a host's list. Never an aggregate. */
export interface IPayoutQueries {
  /** The host's payouts that the provider accepted, pending or paid, the most recent first. */
  findViewsByHost(hostId: string): Promise<PayoutView[]>;
  /** What the host owes Akoste, per currency they ever owed in, each with its movements, the most recent first (ADR 161). */
  findDebtsByHost(hostId: string): Promise<HostDebtView[]>;
}
