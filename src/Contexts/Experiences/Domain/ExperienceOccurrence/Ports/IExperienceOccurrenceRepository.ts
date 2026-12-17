import { IResult } from '@Architecture/Domain';

import { ExperienceOccurrence } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ExperienceOccurrence';

/** Loads and saves occurrences. It never hands out an identity: an occurrence's id is born when it is scheduled. */
export interface IExperienceOccurrenceRepository {
  findById(id: string): Promise<ExperienceOccurrence | null>;
  /** Saves the occurrence at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(occurrence: ExperienceOccurrence): Promise<IResult<undefined>>;
}
