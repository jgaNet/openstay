import { IResult } from '@Architecture/Domain';

import { Organisation } from '@Contexts/Accounts/Domain/Organisation/Organisation';

/** The organisations as the write side needs them: whole aggregates, loaded and saved at the version they were stored at (ADR 28). */
export interface IOrganisations {
  /** The organisation with this id, whole, or null when none has it. */
  load(organisationId: string): Promise<Organisation | null>;
  /** Saves it; one saved over a newer version is refused with a ConcurrencyConflict, and the handler re-reads (CONC-OPTIMISTIC). */
  save(organisation: Organisation): Promise<IResult<unknown>>;
}
