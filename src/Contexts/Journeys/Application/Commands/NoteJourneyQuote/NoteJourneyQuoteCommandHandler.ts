import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { journeyNotFound } from '@Contexts/Journeys/Domain/Journey/JourneyExceptions';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { NoteJourneyQuoteCommandEvent } from './NoteJourneyQuoteCommandEvent';

/**
 * The owner of a journey notes a quote (ADR 195): Booking says, through the port Journeys owns, whether the caller was given a quote of
 * that id; the journey refuses one they were not (JourneyQuoteNotFound), one of another listing than the one chosen
 * (JourneyQuoteNotForListing), and any on an abandoned journey (JourneyNotOpen). Another account's journey is not found. The quote is
 * kept with the revision it is noted at, which stays; the result is `{ id, revision }`.
 */
export class NoteJourneyQuoteCommandHandler extends CommandHandler<NoteJourneyQuoteCommandEvent> {
  constructor(
    private readonly journeys: IJourneyRepository,
    private readonly stays: IJourneyStays,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: NoteJourneyQuoteCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return caller;

    const journey = await this.journeys.findById(payload.journeyId);
    if (!journey) return Result.fail(journeyNotFound());

    const quote = await this.stays.findQuote(payload.quoteId, caller.data.value);
    const noted = journey.noteQuote({ by: caller.data.value, quoteId: payload.quoteId, quote, at: this.clock() });
    if (noted.isFailure()) return noted;

    const saved = await this.journeys.save(journey);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(journey, context);
    return Result.ok({ id: journey.id, revision: journey.revision });
  }
}
