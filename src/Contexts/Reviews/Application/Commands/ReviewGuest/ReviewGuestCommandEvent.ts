import { CommandEvent } from '@Architecture/Domain';

/** Asks to review the guest of a stay the caller hosts: a rating, a comment and, if the host gives one, an appreciation; the review's id is the result. */
export class ReviewGuestCommandEvent extends CommandEvent<{
  bookingId: string;
  rating: number;
  comment: string;
  appreciation?: string | null;
}> {}
