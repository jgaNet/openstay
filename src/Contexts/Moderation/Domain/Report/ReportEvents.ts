import { DomainEvent } from '@Architecture/Domain';

/** A report was opened, for the administrators: on a message, or on a published review. */
export class ReportMadeEvent extends DomainEvent<{
  reportId: string;
  kind: 'message' | 'review';
  reporterId: string;
}> {}
