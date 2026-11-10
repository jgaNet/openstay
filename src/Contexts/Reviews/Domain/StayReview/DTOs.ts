/** What a review is made of when it is written: the stay it is of, the day and instant it is written on, and the review itself. */
export interface StayReviewInput {
  bookingId: string;
  listingId: string;
  authorId: string;
  checkOut: string;
  tookPlace: boolean;
  today: string;
  at: Date;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
}

/** The stored review: the id it was born with, its booking and what it says, and the version it was read at. */
export interface StayReviewSnapshot {
  id: string;
  bookingId: string;
  listingId: string;
  authorId: string;
  checkOut: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
  version: number;
}
