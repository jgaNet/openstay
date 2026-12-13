import { IResult } from '@Architecture/Domain';

import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IProviderFeeSchedule } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeSchedule';

/** The provider's published fee schedule, asked of the provider each time (`GET /fees`); Port Ouvert keeps no copy of it (feature 90). */
export class ProviderFeeSchedule implements IProviderFeeSchedule {
  constructor(private readonly provider: IPaymentProvider) {}

  feeOn(amount: number, currency: string): Promise<IResult<number>> {
    return this.provider.fee({ amount, currency });
  }
}
