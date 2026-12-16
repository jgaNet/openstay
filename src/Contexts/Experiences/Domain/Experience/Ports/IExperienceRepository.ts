import { IResult } from '@Architecture/Domain';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';

/** Loads and saves experiences. It never hands out an identity: an experience's id is born when it is drafted. */
export interface IExperienceRepository {
  findById(id: string): Promise<Experience | null>;
  /** Saves the experience at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(experience: Experience): Promise<IResult<undefined>>;
}
