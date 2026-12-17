import { IResult } from '@Architecture/Domain';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';

/** Loads and saves experiences. It never hands out an identity: an experience's id is born when it is drafted. */
export interface IExperienceRepository {
  findById(id: string): Promise<Experience | null>;
  /**
   * The experiences the account drafted for itself — of no organisation — whatever their status: what becomes of them when the account
   * closes is a rule of the domain; those it drafted for an organisation are the organisation's, and not among them.
   */
  findOwnBy(accountId: string): Promise<Experience[]>;
  /** Saves the experience at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(experience: Experience): Promise<IResult<undefined>>;
}
