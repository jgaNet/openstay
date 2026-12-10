/** The host's reply as the screens read it. */
export interface ReplyReadModel {
  text: string;
  createdAt: string;
}

/** The traveller's review as the screens read it, with the stay it is of and its reply, `null` when there is none. */
export interface TravellerReviewReadModel {
  id: string;
  bookingId: string;
  authorId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
  reply: ReplyReadModel | null;
  /** Whether an upheld report removed it: a removed review is read by no one. */
  removed: boolean;
}

/** The guest review as the screens read it, with the stay it is of. */
export interface GuestReviewReadModel {
  id: string;
  bookingId: string;
  authorId: string;
  rating: number;
  comment: string;
  /** The appreciation the host gave the guest (ADR 146), `null` when they gave none. */
  appreciation: string | null;
  createdAt: string;
  /** Whether an upheld report removed it: a removed review is read by no one. */
  removed: boolean;
}

/**
 * The two reviews of a stay as the screens read them, each `null` when it is not written. The check-out and the traveller are kept
 * with them, because the publication of both is decided on them (ADR 60).
 */
export interface StayReviewsReadModel {
  bookingId: string;
  listingId: string;
  travellerId: string;
  checkOut: string;
  traveller: TravellerReviewReadModel | null;
  guest: GuestReviewReadModel | null;
}

/** The host's reply as the API shows it. */
export interface ReplyView {
  text: string;
  createdAt: string;
}

/** The traveller's review as the API shows it: with its reply, `null` when there is none. */
export interface ReviewView {
  id: string;
  bookingId: string;
  authorId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
  createdAt: string;
  reply: ReplyView | null;
}

/** A host's rating as the API shows it: the overall of all their listings' published reviews, `null` with none, and their count. */
export interface HostRatingView {
  overall: number | null;
  count: number;
}

/** The guest review as the API shows it. */
export interface GuestReviewView {
  id: string;
  bookingId: string;
  authorId: string;
  rating: number;
  comment: string;
  appreciation: string | null;
  createdAt: string;
}
