import { HoldReadModel } from '@Contexts/Booking/Application/ReadModel/HoldReadModel';

/** The holds as the read side shows them: what a screen needs, never an aggregate. */
export interface IHoldQueries {
  /** The holds a traveller has still running at `at`, the most recently made first. */
  findRunningByTraveller(travellerId: string, at: string): Promise<HoldReadModel[]>;
}
