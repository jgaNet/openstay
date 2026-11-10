/** A stay the aggregate is opened for: its booking, its listing, its traveller and its check-out. */
export interface OpenStayReviews {
  bookingId: string;
  listingId: string;
  travellerId: string;
  checkOut: string;
}

/** The traveller's review as it is written: its author, whether the stay took place, the day and instant, and what it says. */
export interface TravellerReviewInput {
  authorId: string;
  tookPlace: boolean;
  today: string;
  at: Date;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
}

/** The guest review as it is written: its author, whether the stay took place, the day and instant, and what it says. */
export interface GuestReviewInput {
  authorId: string;
  tookPlace: boolean;
  today: string;
  at: Date;
  rating: number;
  comment: string;
}

/** The host's reply as stored: its text and when it was written. */
export interface ReplySnapshot {
  text: string;
  createdAt: string;
}

/** The reply to the traveller's review as it is written: the review it answers, its author, the day and instant, and what it says. */
export interface ReplyInput {
  reviewId: string;
  authorId: string;
  today: string;
  at: Date;
  text: string;
}

/** The traveller's review as stored: its id, its author, its three ratings, its comment, when it was written and its one reply. */
export interface TravellerReviewSnapshot {
  id: string;
  authorId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
  reply: ReplySnapshot | null;
}

/** The guest review as stored: its id, its author (the host or a manager), its rating, its comment and when it was written. */
export interface GuestReviewSnapshot {
  id: string;
  authorId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

/** The stored aggregate: the stay, its two reviews where they are written, and the version it was read at. */
export interface StayReviewSnapshot {
  id: string;
  bookingId: string;
  listingId: string;
  travellerId: string;
  checkOut: string;
  traveller: TravellerReviewSnapshot | null;
  guest: GuestReviewSnapshot | null;
  version: number;
}
