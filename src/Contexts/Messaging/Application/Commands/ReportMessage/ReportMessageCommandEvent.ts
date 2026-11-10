import { CommandEvent } from '@Architecture/Domain';

/** Asks to report a message the caller reads, from the other side of its conversation, for a reason; the report's id is the result. */
export class ReportMessageCommandEvent extends CommandEvent<{ messageId: string; reason: string }> {}
