import { DomainEvent } from '@Architecture/Domain';

/** An administrator decision was written down: one entry for one decision, recorded with the state the decision changes. */
export class AuditEntryRecordedEvent extends DomainEvent<{
  entryId: string;
  action: string;
  subjectId: string;
}> {}
