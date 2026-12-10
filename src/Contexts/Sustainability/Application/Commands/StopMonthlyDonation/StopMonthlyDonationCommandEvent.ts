import { CommandEvent } from '@Architecture/Domain';

export interface StopMonthlyDonationPayload {
  monthlyDonationId: string;
}

/** A donor stops their monthly donation: no month is taken after it (ADR 139). */
export class StopMonthlyDonationCommandEvent extends CommandEvent<StopMonthlyDonationPayload> {}
