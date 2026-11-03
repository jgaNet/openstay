import { StatementRange } from '@Contexts/Payments/Domain/Ledger/StatementRange';
import { StatementReadModel } from '@Contexts/Payments/Application/ReadModel/StatementReadModel';

/** The statements a host reads: never an aggregate, and never a line of another host. */
export interface ILedgerQueries {
  /**
   * The host's lines whose day is in the range, oldest first, and the balance: the sum of every line of the host before the range's end,
   * from the first one kept.
   */
  statementFor(hostId: string, range: StatementRange): Promise<StatementReadModel>;
}
