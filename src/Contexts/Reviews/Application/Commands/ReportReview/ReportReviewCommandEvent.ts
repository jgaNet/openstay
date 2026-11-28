import { CommandEvent } from '@Architecture/Domain';

/** Asks to report a published review of a stay, by an account other than its author, for a reason; the report's id is the result. */
export class ReportReviewCommandEvent extends CommandEvent<{ reviewId: string; reason: string }> {}
