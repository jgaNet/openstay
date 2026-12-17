import { OccurrenceStatus } from './DTOs';

/** An occurrence as it is read: when it starts and ends on a clock of the place and as instants, its capacity and its status. */
export interface OccurrenceView {
  id: string;
  experienceId: string;
  /** `YYYY-MM-DDTHH:MM`, in `timeZone`. */
  start: string;
  end: string;
  timeZone: string;
  /** ISO 8601, in UTC. */
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  status: OccurrenceStatus;
  cancelledAt: string | null;
}
