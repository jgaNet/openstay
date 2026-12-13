import { IProviderFeeQueries } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeQueries';
import { IProviderFees } from '@Contexts/Sustainability/Application/Ports/IProviderFees';

/** Answers Sustainability's `IProviderFees` from Payments' read model (feature 82): Payments owns the provider's fees, kept at Port Ouvert's clock. */
export class PaymentsProviderFees implements IProviderFees {
  constructor(private readonly fees: IProviderFeeQueries) {}

  feesBetween(from: string, to: string): Promise<number> {
    return this.fees.totalBetween(from, to);
  }

  otherFeesBetween(from: string, to: string): Promise<{ currency: string; amount: number }[]> {
    return this.fees.otherTotalsBetween(from, to);
  }
}
