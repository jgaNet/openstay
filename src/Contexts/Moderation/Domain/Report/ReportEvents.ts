import { DomainEvent } from '@Architecture/Domain';

/** A report was opened on a message, for the administrators. */
export class ReportMadeEvent extends DomainEvent<{ reportId: string; messageId: string; reporterId: string }> {}
