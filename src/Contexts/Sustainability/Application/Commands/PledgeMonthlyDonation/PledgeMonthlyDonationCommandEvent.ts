import { CommandEvent } from '@Architecture/Domain';

export interface PledgeMonthlyDonationPayload {
  /** The amount taken each month, in cents, at least 100. */
  amount: number;
  /** Whether each month may be shown by name; false unless given. */
  public: boolean;
  /** The name shown when it is public, 1 to 100 characters; null when it is not. */
  name: string | null;
}

/** A signed-in account pledges to give an amount every month (ADR 139). */
export class PledgeMonthlyDonationCommandEvent extends CommandEvent<PledgeMonthlyDonationPayload> {}
