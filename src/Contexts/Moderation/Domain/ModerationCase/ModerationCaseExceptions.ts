import { Exception } from '@Architecture/Domain';

/** A reason is one of inaccurate, scam, offensive, unsafe, asked-for-money (a free host who asked for money, the free-hosting storm) or other. */
export class InvalidListingReportReason extends Exception {
  constructor(reason: string | null) {
    super({
      service: 'Moderation',
      type: 'InvalidListingReportReason',
      message: 'A reason is one of inaccurate, scam, offensive, unsafe, asked-for-money, other',
      context: { reason },
    });
  }
}

/** The details of a listing report are at most 1,000 characters. */
export class InvalidListingReportDetails extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Moderation',
      type: 'InvalidListingReportDetails',
      message: 'The details of a report are at most 1,000 characters',
      context: { length },
    });
  }
}

/** A reason of a message or a review report is 1 to 500 characters. */
export class InvalidReportReason extends Exception {
  constructor(length: number) {
    super({
      service: 'Moderation',
      type: 'InvalidReportReason',
      message: 'A reason is 1 to 500 characters',
      context: { length },
    });
  }
}

/** The host of a listing, and the members of its organisation, do not report it. */
export class CannotReportThisListing extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Moderation',
      type: 'CannotReportThisListing',
      message: 'The host and the members of its organisation do not report their own listing',
      context: { listingId },
    });
  }
}

/** The account has an open report of this listing already: it waits for the administrators. */
export class ListingAlreadyReported extends Exception {
  constructor(listingId: string) {
    super({
      service: 'Moderation',
      type: 'ListingAlreadyReported',
      message: 'You have an open report of this listing already',
      context: { listingId },
    });
  }
}

/** A note that closes a report is 1 to 500 characters. */
export class InvalidClosingNote extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Moderation',
      type: 'InvalidClosingNote',
      message: 'A note is 1 to 500 characters',
      context: { length },
    });
  }
}

/** A report is closed once: a second dismissal or upholding is refused. */
export class ReportAlreadyClosed extends Exception {
  constructor(reportId: string, status: string) {
    super({
      service: 'Moderation',
      type: 'ReportAlreadyClosed',
      message: 'This report is closed already',
      context: { reportId, status },
    });
  }
}

/** Only an administrator reads a report. */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({ service: 'Moderation', type: 'NotAnAdministrator', message: 'Only an administrator reads a report' });
  }
}

/** No report has this id. */
export class ReportNotFound extends Exception {
  constructor(id: string) {
    super({ service: 'Moderation', type: 'ReportNotFound', message: 'No report has this id', context: { id } });
  }
}

/** Only the account the subject of a decision belongs to appeals it (ADR 154). */
export class NotTheOwner extends Exception {
  constructor(reportId: string) {
    super({
      service: 'Moderation',
      type: 'NotTheOwner',
      message: 'Only the person the decision concerns appeals it',
      context: { reportId },
    });
  }
}

/** Only an upheld decision is appealed: a dismissed one, or a report not yet decided, is not (ADR 154). */
export class DecisionNotUpheld extends Exception {
  constructor(reportId: string, status: string) {
    super({
      service: 'Moderation',
      type: 'DecisionNotUpheld',
      message: 'Only an upheld decision can be appealed',
      context: { reportId, status },
    });
  }
}

/** A decision is appealed once (ADR 154). */
export class AlreadyAppealed extends Exception {
  constructor(reportId: string) {
    super({
      service: 'Moderation',
      type: 'AlreadyAppealed',
      message: 'This decision was appealed already',
      context: { reportId },
    });
  }
}

/** A decision is appealed within six months of it, and no later (ADR 154). */
export class AppealPeriodOver extends Exception {
  constructor(reportId: string, appealUntil: string) {
    super({
      service: 'Moderation',
      type: 'AppealPeriodOver',
      message: 'The six months to appeal this decision are over',
      context: { reportId, appealUntil },
    });
  }
}

/** The reason of an appeal is 1 to 2,000 characters. */
export class InvalidAppealReason extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Moderation',
      type: 'InvalidAppealReason',
      message: 'A reason is 1 to 2,000 characters',
      context: { length },
    });
  }
}

/** No appeal of this decision waits for an answer (ADR 154). */
export class NoOpenAppeal extends Exception {
  constructor(reportId: string) {
    super({
      service: 'Moderation',
      type: 'NoOpenAppeal',
      message: 'No appeal of this decision waits for an answer',
      context: { reportId },
    });
  }
}

/** An appeal is answered by another administrator than the one who took the decision (ADR 154, DSA art. 20). */
export class CannotAnswerOwnDecision extends Exception {
  constructor(reportId: string) {
    super({
      service: 'Moderation',
      type: 'CannotAnswerOwnDecision',
      message: 'Another administrator than the one who decided answers the appeal',
      context: { reportId },
    });
  }
}

/** A reason of an experience report is one of inaccurate, scam, offensive, unsafe, asked-for-money or other, as a listing's. */
export class InvalidExperienceReportReason extends Exception {
  constructor(reason: string | null) {
    super({
      service: 'Moderation',
      type: 'InvalidExperienceReportReason',
      message: 'A reason is one of inaccurate, scam, offensive, unsafe, asked-for-money, other',
      context: { reason },
    });
  }
}

/** The details of an experience report are at most 1,000 characters. */
export class InvalidExperienceReportDetails extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Moderation',
      type: 'InvalidExperienceReportDetails',
      message: 'The details of a report are at most 1,000 characters',
      context: { length },
    });
  }
}

/** The organiser side of an experience — the account that drafted it for itself, or its organisation's members — do not report it. */
export class CannotReportThisExperience extends Exception {
  constructor(experienceId: string) {
    super({
      service: 'Moderation',
      type: 'CannotReportThisExperience',
      message: 'The organiser side of an experience does not report it',
      context: { experienceId },
    });
  }
}

/** The account has an open report of this experience already: it waits for the administrators. */
export class ExperienceAlreadyReported extends Exception {
  constructor(experienceId: string) {
    super({
      service: 'Moderation',
      type: 'ExperienceAlreadyReported',
      message: 'You have an open report of this experience already',
      context: { experienceId },
    });
  }
}
