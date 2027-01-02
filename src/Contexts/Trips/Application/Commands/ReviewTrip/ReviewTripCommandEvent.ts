import { CommandEvent } from '@Architecture/Domain';

export interface ReviewTripPayload {
  tripId: string;
  rating: number;
  comment?: string | null;
}

/** A member reviews their trip from its last day on: 1 to 5 stars and a comment, or none (the storm trip-review). */
export class ReviewTripCommandEvent extends CommandEvent<ReviewTripPayload> {}
