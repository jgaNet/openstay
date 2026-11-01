import { HoldView } from '@Contexts/Booking/Application/ReadModel/HoldView';

/** What Booking reads of holds, answered from committed rows. Read models only. */
export interface IHoldQueries {
  /**
   * The holds a traveller has running at `at`, the present unless it is given: still held, and not yet run out. The one
   * that runs out soonest comes first.
   */
  mine(travellerId: string, at?: Date): Promise<HoldView[]>;
}
