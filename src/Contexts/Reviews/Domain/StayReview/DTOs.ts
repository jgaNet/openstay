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
  /** One of the appreciations a host may give (ADR 145), or none. */
  appreciation?: string | null;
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
  /** Whether an upheld report removed it: a removed review is read by no one, its reply with it, and its author cannot write it again. */
  removed: boolean;
}

/** The guest review as stored: its id, its author (the host or a manager), its rating, its comment and when it was written. */
export interface GuestReviewSnapshot {
  id: string;
  authorId: string;
  rating: number;
  comment: string;
  /** The appreciation the host gave the guest (ADR 145), `null` when they gave none. */
  appreciation: string | null;
  createdAt: string;
  /** Whether an upheld report removed it: a removed review is read by no one and its author cannot write it again. */
  removed: boolean;
}

/** A report of a published review, as stored: its id, the review reported, who reported it, why and when. */
export interface ReviewReportSnapshot {
  id: string;
  reviewId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}

/** The stored aggregate: the stay, its two reviews where they are written, their reports, and the version it was read at. */
export interface StayReviewSnapshot {
  id: string;
  bookingId: string;
  listingId: string;
  travellerId: string;
  checkOut: string;
  traveller: TravellerReviewSnapshot | null;
  guest: GuestReviewSnapshot | null;
  /** The reports of the stay's reviews, in the order they were made. */
  reports: ReviewReportSnapshot[];
  version: number;
}

/** The report of a published review as it is written: the review, its reporter, the day and instant, and the reason. */
export interface ReviewReportInput {
  reviewId: string;
  reporterId: string;
  today: string;
  at: Date;
  reason: string;
}
