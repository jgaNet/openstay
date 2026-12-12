import { IResult } from '@Architecture/Domain';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';

/**
 * The pages as aggregates: loaded and saved whole. It answers the two facts about the collection the rules need: whether a
 * name is taken, and whether an owner already has a page (the direct-channel storm). The database holds both unique, so that of
 * two pages opened at once under one name, or for one owner, the second is a conflict, re-decided as the refusal it is.
 */
export interface IHostPageRepository {
  findById(id: string): Promise<HostPage | null>;
  /** Whether a page has the name now; a name renamed away from is free at once. */
  isNameTaken(name: string): Promise<boolean>;
  /** Whether the owner already has a page. */
  hasPage(owner: HostPageOwner): Promise<boolean>;
  save(page: HostPage): Promise<IResult<undefined>>;
}
