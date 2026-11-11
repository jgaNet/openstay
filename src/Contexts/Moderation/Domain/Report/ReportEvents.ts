import { DomainEvent } from '@Architecture/Domain';

/** A report was opened, for the administrators: on a message, on a published review, or on a listing. */
export class ReportMadeEvent extends DomainEvent<{
  reportId: string;
  kind: 'message' | 'review' | 'listing';
  reporterId: string;
}> {}
