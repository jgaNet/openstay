/** A review as the screens read it, with the check-out it is of (the publication is decided on it, it is not shown). */
export interface StayReviewReadModel {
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
}

/** A review as the API shows it. */
export interface ReviewView {
  id: string;
  bookingId: string;
  authorId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
}
