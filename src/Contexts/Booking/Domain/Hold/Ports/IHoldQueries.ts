import { HoldView } from '@Contexts/Booking/Domain/Hold/HoldReadModels';

/** The holds as their traveller reads them. */
export interface IHoldQueries {
  /** The traveller's holds still running at `at`, the one ending first first. */
  findRunningByTraveller(travellerId: string, at: Date): Promise<HoldView[]>;
}
