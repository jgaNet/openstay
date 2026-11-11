import { CommandEvent } from '@Architecture/Domain';

/** Asks to report a listing the caller can see, for a reason of the list, with details if any; the report's id is the result. */
export class ReportListingCommandEvent extends CommandEvent<{ listingId: string; reason: string; details?: string }> {}
