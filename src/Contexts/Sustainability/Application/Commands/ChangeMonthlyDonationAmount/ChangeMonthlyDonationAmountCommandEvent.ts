import { CommandEvent } from '@Architecture/Domain';

export interface ChangeMonthlyDonationAmountPayload {
  monthlyDonationId: string;
  /** The new amount, in cents, at least 100, taken from the next month on. */
  amount: number;
}

/** A donor changes the amount of their monthly donation, from the next month on (ADR 139). */
export class ChangeMonthlyDonationAmountCommandEvent extends CommandEvent<ChangeMonthlyDonationAmountPayload> {}
