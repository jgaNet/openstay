import { CommandEvent } from '@Architecture/Domain';

/** Asks to review a stay the caller travelled: three ratings and a comment; the review's id is the result. */
export class ReviewStayCommandEvent extends CommandEvent<{
  bookingId: string;
  cleanliness: number;
  accuracy: number;
  communication: number;
  comment: string;
}> {}
