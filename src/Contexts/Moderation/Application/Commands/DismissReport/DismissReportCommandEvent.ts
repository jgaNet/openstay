import { CommandEvent } from '@Architecture/Domain';

import { CloseReportPayload } from '@Contexts/Moderation/Application/Commands/CloseReport/CloseReportPayload';

/** An administrator dismisses a report, with a note of 1 to 500 characters saying why. */
export class DismissReportCommandEvent extends CommandEvent<CloseReportPayload> {}
