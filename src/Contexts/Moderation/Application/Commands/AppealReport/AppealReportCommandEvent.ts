import { CommandEvent } from '@Architecture/Domain';

/** The account an upheld decision concerns appeals it, on the report named in its notice, with a reason of 1 to 2,000 characters. */
export class AppealReportCommandEvent extends CommandEvent<{ reportId: string; reason: string }> {}
