import { IResult, Result } from '@Architecture/Domain';

import { CardFeeNotSettled } from './CardFeeExceptions';
import { IPassThroughCountries } from '@Contexts/Pricing/Domain/CardFee/Ports/IPassThroughCountries';
import { IProviderFees } from '@Contexts/Pricing/Domain/CardFee/Ports/IProviderFees';

/** The most times the provider is asked again for one line: its fee grows by cents with the amount, so the answer settles in a few. */
const MAX_ASKS = 20;

/**
 * The card fee line of a quote (feature 90, ADR 89): a domain service, since it spans two ports. Where an administrator says the
 * law of the listing's country allows it, the fee for paying the booking is the traveller's, a line of the quote. Its amount is the
 * provider's fee on the whole payment, line included, so that the provider keeps exactly that line: the smallest `c` for which the
 * schedule's fee on `t + c` is `c`, `t` being the sum of the quote's other lines. It is found by asking for the fee on `t`, then on
 * `t` plus the last answer, until the answer no longer changes. Other countries have no line; the provider is asked for none of them.
 */
export class CardFees {
  constructor(
    private readonly countries: IPassThroughCountries,
    private readonly fees: IProviderFees,
  ) {}

  /** The line's amount in cents, or `null` when the country is not on the list. A provider that does not answer is a failed Result. */
  async lineFor({
    country,
    currency,
    total,
  }: {
    country: string;
    currency: string;
    total: number;
  }): Promise<IResult<number | null>> {
    if (!(await this.countries.isPassedOn(country))) return Result.ok(null);

    let line = 0;
    for (let asks = 0; asks < MAX_ASKS; asks++) {
      const fee = await this.fees.feeOn(total + line, currency);
      if (fee.isFailure()) return Result.fail(fee.error);
      if (fee.data === line) return Result.ok(line > 0 ? line : null);
      line = fee.data;
    }
    return Result.fail(new CardFeeNotSettled());
  }
}
