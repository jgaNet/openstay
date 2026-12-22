import { JourneyConstraintsValue, JourneyKind, JourneyStatus } from './DTOs';

/**
 * A journey as its owner reads it: its constraints at its revision, whether it is open, when it started and last changed. Where it
 * stands and the next step it allows are read from the owning contexts, in a later slice (ADR 195): this view carries neither.
 */
export interface JourneyView {
  id: string;
  kind: JourneyKind;
  revision: number;
  status: JourneyStatus;
  constraints: JourneyConstraintsValue;
  startedAt: string;
  changedAt: string;
}
