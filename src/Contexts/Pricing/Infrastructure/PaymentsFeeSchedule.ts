import { IResult } from '@Architecture/Domain';

import { IProviderFees } from '@Contexts/Pricing/Domain/CardFee/Ports/IProviderFees';
import { IProviderFeeSchedule } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeSchedule';

/**
 * Answers Pricing's IProviderFees from Payments' fee schedule: the provider's own fee for an amount, asked each time. Payments' refusals
 * (no provider, no answer) reach Pricing as they are, so that a quote names what refused it (feature 90).
 */
export class PaymentsFeeSchedule implements IProviderFees {
  constructor(private readonly schedule: IProviderFeeSchedule) {}

  feeOn(amount: number, currency: string): Promise<IResult<number>> {
    return this.schedule.feeOn(amount, currency);
  }
}
