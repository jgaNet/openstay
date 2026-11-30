import { IResult } from '@Architecture/Domain';

import { Allotment } from '@Contexts/Hotels/Domain/Allotment/Allotment';

/** Keeps allotments. It never hands out an identity: an allotment's id is born when the rooms are allotted. */
export interface IAllotmentRepository {
  findById(id: string): Promise<Allotment | null>;
  /** Saves the allotment at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(allotment: Allotment): Promise<IResult<undefined>>;
}
