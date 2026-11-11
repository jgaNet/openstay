import { IResult } from '@Architecture/Domain';

import { AuditEntry } from '@Contexts/Backoffice/Domain/AuditEntry/AuditEntry';

/** Writes the audit entries. An entry is written once and never changed, so there is no load and no update. */
export interface IAuditEntryRepository {
  save(entry: AuditEntry): Promise<IResult<undefined>>;
}
