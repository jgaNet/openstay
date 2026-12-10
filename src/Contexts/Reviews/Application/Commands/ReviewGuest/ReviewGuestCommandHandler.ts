import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingHosts } from '@Contexts/Reviews/Application/Ports/IListingHosts';
import { IStays } from '@Contexts/Reviews/Application/Ports/IStays';
import { IStayReviewRepository } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewRepository';
import { NotTheHost } from '@Contexts/Reviews/Domain/StayReview/StayReviewExceptions';
import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

import { ReviewGuestCommandEvent } from './ReviewGuestCommandEvent';

/**
 * The host of the listing, or a manager of its organisation, writes the review of the guest of a stay that took place, once, in the
 * window after the check-out (ADR 60). A booking the caller cannot read does not exist for them; a caller who may read it but is not the
 * host or a manager is refused. The result is the review's id.
 */
export class ReviewGuestCommandHandler extends CommandHandler<ReviewGuestCommandEvent> {
  constructor(
    private readonly reviews: IStayReviewRepository,
    private readonly stays: IStays,
    private readonly listings: IListingHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReviewGuestCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Reviews');
    if (by.isFailure()) return by;

    const at = this.clock();
    const stay = await this.stays.findStay(payload.bookingId, by.data.value, dayOf(at), at);
    if (!stay || !stay.mayRead) return Result.fail(new NotFoundException('Reviews', 'Booking not found'));

    const listing = await this.listings.findListing(stay.listingId, by.data.value);
    if (!listing) return Result.fail(new NotFoundException('Reviews', 'Listing not found'));
    if (listing.hostId !== by.data.value && !listing.managesOrganisation) {
      return Result.fail(new NotTheHost(payload.bookingId));
    }

    const reviews =
      (await this.reviews.findByBooking(payload.bookingId)) ??
      StayReviews.open({
        bookingId: payload.bookingId,
        listingId: stay.listingId,
        travellerId: stay.travellerId,
        checkOut: stay.checkOut,
      });
    const id = reviews.reviewByGuest({
      authorId: by.data.value,
      tookPlace: stay.tookPlace,
      today: dayOf(at),
      at,
      rating: payload.rating,
      comment: payload.comment,
      appreciation: payload.appreciation ?? null,
    });
    if (id.isFailure()) return id;

    const saved = await this.reviews.save(reviews);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(reviews, context);
    return Result.ok({ id: id.data });
  }
}
