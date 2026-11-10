import { ReviewView, StayReviewReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

/** A review as the API shows it: its id, its booking, its author, its ratings, its comment and when it was written. */
export function toReviewView(review: StayReviewReadModel): ReviewView {
  return {
    id: review.id,
    bookingId: review.bookingId,
    authorId: review.authorId,
    cleanliness: review.cleanliness,
    accuracy: review.accuracy,
    communication: review.communication,
    comment: review.comment,
    createdAt: review.createdAt,
  };
}
