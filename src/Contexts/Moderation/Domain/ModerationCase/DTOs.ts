/**
 * What a report is about: a message of a conversation, a published review, a listing, a passport photo (ADR 145), or an experience of
 * the catalogue (the experience-catalog storm).
 */
export type ReportKind = 'message' | 'review' | 'listing' | 'passport-photo' | 'experience';

/** The subject of a case: its kind and the id of the message, the review, the listing, the passport photo or the experience. */
export interface CaseSubject {
  kind: ReportKind;
  subjectId: string;
}

/** A report is open until an administrator closes it: dismissed, or upheld. */
export type ReportStatus = 'OPEN' | 'DISMISSED' | 'UPHELD';

/** How a report is closed: the status it takes. */
export type ReportDecision = Exclude<ReportStatus, 'OPEN'>;

/** One report of a case as the case keeps it. A closed report has its note, who closed it and when; an open one has none. */
export interface ReportEntrySnapshot {
  id: string;
  reporterId: string;
  reason: string;
  details: string | null;
  reportedAt: string;
  status: ReportStatus;
  note: string | null;
  closedBy: string | null;
  closedAt: string | null;
}

/** The case of one subject as it is kept, with its version. */
export interface ModerationCaseSnapshot extends CaseSubject {
  id: string;
  version: number;
  reports: ReportEntrySnapshot[];
}

/** What the reporting side says of a listing to the caller: whether it can be seen, and whether the caller is its host or a member. */
export interface ListingReporter {
  canSee: boolean;
  isHost: boolean;
  isMember: boolean;
}

/** One report of a listing, as the command asks for it. `at` is when it is made, read once at the edge. */
export interface ListingReportInput {
  reporterId: string;
  reason: string;
  details?: string;
  at: Date;
  reporter: ListingReporter;
}

/**
 * What the reporting side says of an experience to the caller: whether it is shown to anyone (published, and not suspended by
 * moderation), and whether the caller is on its organiser side.
 */
export interface ExperienceReporter {
  isShown: boolean;
  isOrganiser: boolean;
}

/** One report of an experience, as the command asks for it. `at` is when it is made, read from the clock. */
export interface ExperienceReportInput {
  reporterId: string;
  reason: string;
  details?: string;
  at: Date;
  reporter: ExperienceReporter;
}

/** One report of a message or a review, as the context that holds the thing announced it. `id` is the one it was born with. */
export interface ReceivedReportInput {
  id: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}

/** An administrator's closing of one report: the note saying why, who closed it and when. */
export interface CloseReportInput {
  reportId: string;
  note: string;
  by: string;
  at: Date;
}
