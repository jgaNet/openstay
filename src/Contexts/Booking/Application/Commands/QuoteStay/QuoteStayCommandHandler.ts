import { IResult, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { ITravellers } from '@Contexts/Booking/Domain/Quote/Ports/ITravellers';
import { StayQuoting } from '@Contexts/Booking/Domain/Quote/StayQuoting';
import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';

/**
 * A signed-in traveller asks for a quote; its id is the operation's result. How long a quote is valid,
 * in seconds, is given by the wiring (QUOTE_TTL_SECONDS, storm hot spot); the time is a parameter.
 */
export class QuoteStayCommandHandler extends CommandHandler<QuoteStayCommandEvent> {
  constructor(
    private readonly quotes: IQuoteRepository,
    private readonly travellers: ITravellers,
    private readonly listings: IListingTerms,
    private readonly calendars: ICalendars,
    private readonly validFor: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: QuoteStayCommandEvent, context: ExecutionContext): Promise<IResult<{ id: string }>> {
    const traveller = requireSignedIn(context, 'Booking');
    if (traveller.isFailure()) return traveller;

    const quote = await new StayQuoting(this.travellers, this.listings, this.calendars).quote({
      traveller: traveller.data,
      ...payload,
      validFor: this.validFor,
      now: this.now(),
    });
    if (quote.isFailure()) return quote;

    const saved = await this.quotes.save(quote.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(quote.data, context);
    return Result.ok({ id: quote.data._id.value });
  }
}
