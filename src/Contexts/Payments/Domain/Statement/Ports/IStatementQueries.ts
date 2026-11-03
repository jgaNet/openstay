import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Statement } from '@Contexts/Payments/Domain/Statement/StatementReadModels';

/** A host's statement, as a read model. Never an aggregate: the ledger has none (ADR 39). */
export interface IStatementQueries {
  /** The host's lines within the range, oldest first, and the balance up to the range's end. */
  findStatement(hostId: string, range: StatementRange): Promise<Statement>;
}
