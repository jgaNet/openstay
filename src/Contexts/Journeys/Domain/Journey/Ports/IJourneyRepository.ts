import { IResult } from '@Architecture/Domain';

import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';

/** Loads and saves journeys. */
export interface IJourneyRepository {
  /** The journey, whoever owns it, or null: whether the caller may touch it is the journey's to say. */
  findById(id: string): Promise<Journey | null>;
  /** Saves the journey at the version it was read at; a journey changed since is a ConcurrencyConflict. */
  save(journey: Journey): Promise<IResult<undefined>>;
}
