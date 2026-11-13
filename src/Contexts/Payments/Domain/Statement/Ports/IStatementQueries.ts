import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Statement } from '@Contexts/Payments/Domain/Statement/StatementReadModels';

/** A host's statement, as a read model. Never an aggregate: the ledger has none (ADR 39). */
export interface IStatementQueries {
  /** The host's lines in one currency within the range, oldest first, and that currency's balance up to the range's end (ADR 88). */
  findStatement(hostId: string, range: StatementRange, currency: string): Promise<Statement>;
}
