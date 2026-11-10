import { CommandEvent } from '@Architecture/Domain';

/** Asks to reply to a traveller's review: the review's id and the reply's text; the reply is written once and never changes. */
export class ReplyToReviewCommandEvent extends CommandEvent<{ reviewId: string; text: string }> {}
