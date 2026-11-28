import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { QuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { displayCurrency, IndicativeTotal, indicativeOf } from '@Contexts/Booking/Domain/Indicative/IndicativePrice';

export type GetQuoteQuery = {
  quoteId: string;
  /** The currency the total is also shown in, indicatively (feature 88); none shows no indicative total. */
  display?: unknown;
};

/** A quote as the traveller reads it: the quote's own terms, and its total in the `display` currency when one is asked (feature 88). */
export type QuoteAnswer = QuoteView & { indicative?: IndicativeTotal };

/**
 * A quote as the traveller who asked for it reads it. Any other caller, and an id that is not there, is the same
 * refusal: the quote is not found. The indicative total follows the rates of the moment, and is never kept with the quote (ADR 87).
 */
export class GetQuoteQueryHandler extends QueryHandler<IQuoteQueries, GetQuoteQuery, IResult<QuoteAnswer>> {
  constructor(
    queries: IQuoteQueries,
    private readonly exchangeRates: IExchangeRates,
  ) {
    super(queries);
  }

  async execute({ quoteId, display: raw }: GetQuoteQuery, context: ExecutionContext): Promise<IResult<QuoteAnswer>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);
    const display = displayCurrency(raw);
    if (display.isFailure()) return Result.fail(display.error);

    const quote = await this.queries.findView(quoteId);
    if (!quote || quote.travellerId !== by.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found'));
    }
    if (display.data === null) return Result.ok(quote);

    const indicative = indicativeOf(quote.total, quote.currency, display.data, await this.exchangeRates.rates());
    return Result.ok(
      indicative
        ? { ...quote, indicative: { currency: display.data, total: indicative.amount, rate: indicative.rate } }
        : quote,
    );
  }
}
