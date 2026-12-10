import { isPublished } from '@Contexts/Reviews/Domain/StayReview/ReviewWindow';
import {
  GuestReviewReadModel,
  GuestReviewView,
  ReviewView,
  StayReviewsReadModel,
  TravellerReviewReadModel,
} from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

/** The traveller's review as the API shows it: its id, its booking, its author, its ratings, its comment, when it was written and its reply. */
export function toReviewView(review: TravellerReviewReadModel): ReviewView {
  return {
    id: review.id,
    bookingId: review.bookingId,
    authorId: review.authorId,
    cleanliness: review.cleanliness,
    accuracy: review.accuracy,
    communication: review.communication,
    comment: review.comment,
    createdAt: review.createdAt,
    reply: review.reply ? { text: review.reply.text, createdAt: review.reply.createdAt } : null,
  };
}

/** The guest review as the API shows it: its id, its booking, its author, its rating, its comment and when it was written. */
export function toGuestReviewView(review: GuestReviewReadModel): GuestReviewView {
  return {
    id: review.id,
    bookingId: review.bookingId,
    authorId: review.authorId,
    rating: review.rating,
    comment: review.comment,
    appreciation: review.appreciation,
    createdAt: review.createdAt,
  };
}

/** Whether the stay's two reviews are published on `today`: both written, or the window closed (ADR 60). */
export function publishedOn(stay: StayReviewsReadModel, today: string): boolean {
  return isPublished(stay.checkOut, today, stay.traveller !== null && stay.guest !== null);
}
