import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries, QuoteView } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';

/** A quote as its traveller reads it. */
export type QuoteDetails = Omit<QuoteView, 'travellerId'>;

/** A signed-in account reads a quote. Only the traveller who asked for a quote reads it; to anyone else it does not exist. */
export class GetQuoteQueryHandler extends QueryHandler<IQuoteQueries, { id: string }, IResult<QuoteDetails>> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<QuoteDetails>> {
    const traveller = requireSignedIn(context, 'Booking');
    if (traveller.isFailure()) return traveller;
    const quote = await this.queries.findQuote(id);
    if (!quote || quote.travellerId !== traveller.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found', { id }));
    }
    const { listingId, checkIn, checkOut, guests, nights, lines, total, cancellationPolicy, validUntil } = quote;
    return Result.ok({
      id,
      listingId,
      checkIn,
      checkOut,
      guests,
      nights,
      lines,
      total,
      cancellationPolicy,
      validUntil,
    });
  }
}
