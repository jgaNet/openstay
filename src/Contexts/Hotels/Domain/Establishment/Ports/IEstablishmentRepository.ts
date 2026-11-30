import { IResult } from '@Architecture/Domain';

import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';

/** Loads and saves establishments. It never hands out an identity: an establishment's id is born when it is opened. */
export interface IEstablishmentRepository {
  findById(id: string): Promise<Establishment | null>;
  /** Saves the establishment at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(establishment: Establishment): Promise<IResult<undefined>>;
}
