import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingHosts } from '@Contexts/Reviews/Application/Ports/IListingHosts';
import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';
import { NotTheListingHost } from '@Contexts/Reviews/Domain/StayReview/StayReviewExceptions';

import { ReplyToReviewCommandEvent } from './ReplyToReviewCommandEvent';

/**
 * The host of the reviewed listing, or a manager of its organisation, replies once, for good, to a traveller's review once the stay's
 * reviews are published (ADR 62). A review that does not exist is a not-found; any other signed-in account is refused. Two replies sent
 * at once: the second write conflicts, and the retry re-decides on the first (CONC-OPTIMISTIC).
 */
export class ReplyToReviewCommandHandler extends CommandHandler<ReplyToReviewCommandEvent> {
  constructor(
    private readonly reviews: IStayReviewRepository,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReplyToReviewCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return by;

    const reviews = await this.reviews.findByReview(payload.reviewId);
    if (!reviews) return Result.fail(new NotFoundException('Reviews', 'Review not found'));

    const listing = await this.listings.findListing(reviews.listingId, by.data.value);
    if (!listing) return Result.fail(new NotFoundException('Reviews', 'Listing not found'));
    if (listing.hostId !== by.data.value && !listing.managesOrganisation) {
      return Result.fail(new NotTheListingHost(payload.reviewId));
    }

    const at = this.clock();
    const replied = reviews.replyToTravellerReview({
      reviewId: payload.reviewId,
      authorId: by.data.value,
      today: dayOf(at),
      at,
      text: payload.text,
    });
    if (replied.isFailure()) return replied;

    const saved = await this.reviews.save(reviews);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(reviews, context);
    return Result.ok();
  }
}
