import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { journeyNotFound } from '@Contexts/Journeys/Domain/Journey/JourneyExceptions';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';

import { ChooseJourneyListingCommandEvent } from './ChooseJourneyListingCommandEvent';

/**
 * The owner of a journey chooses a listing (ADR 195): Listings says, through the port Journeys owns, whether it offers one of that id;
 * the journey refuses one it does not (JourneyListingNotFound), and an abandoned journey refuses any (JourneyNotOpen). Another
 * account's journey is not found. The revision stays; the result is `{ id, revision }`.
 */
export class ChooseJourneyListingCommandHandler extends CommandHandler<ChooseJourneyListingCommandEvent> {
  constructor(
    private readonly journeys: IJourneyRepository,
    private readonly listings: IJourneyListings,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ChooseJourneyListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return caller;

    const journey = await this.journeys.findById(payload.journeyId);
    if (!journey) return Result.fail(journeyNotFound());

    const listing = await this.listings.findListing(payload.listingId);
    const chosen = journey.chooseListing({
      by: caller.data.value,
      listingId: payload.listingId,
      available: listing !== null,
      at: this.clock(),
    });
    if (chosen.isFailure()) return chosen;

    const saved = await this.journeys.save(journey);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(journey, context);
    return Result.ok({ id: journey.id, revision: journey.revision });
  }
}
