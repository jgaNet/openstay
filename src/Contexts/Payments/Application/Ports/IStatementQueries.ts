import type { StatementView } from '@Contexts/Payments/Application/ReadModel/StatementView';

/** What Payments reads of a host's statement, answered from committed rows. Read models only. */
export interface IStatementQueries {
  /**
   * The host's lines whose day (UTC) falls from `from` up to the day before `to`, oldest first, ties in the order they were written;
   * and the balance: the sum of every line of the host up to the day before `to`.
   */
  ofHost(hostId: string, range: { from: string; to: string }): Promise<StatementView>;
}
