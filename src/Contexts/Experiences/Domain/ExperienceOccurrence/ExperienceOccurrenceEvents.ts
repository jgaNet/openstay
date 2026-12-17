import { DomainEvent } from '@Architecture/Domain';

/** An occurrence of an experience was scheduled: one fact for each occurrence a schedule created. */
export class OccurrenceScheduledEvent extends DomainEvent<{
  occurrenceId: string;
  experienceId: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  by: string;
  at: string;
}> {}

/** An occurrence of an experience was cancelled: it stays, marked cancelled, and is no longer found on its dates. */
export class OccurrenceCancelledEvent extends DomainEvent<{
  occurrenceId: string;
  experienceId: string;
  by: string;
  at: string;
}> {}
