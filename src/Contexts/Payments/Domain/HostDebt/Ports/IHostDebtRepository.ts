import { IResult } from '@Architecture/Domain';

import { HostDebt } from '@Contexts/Payments/Domain/HostDebt/HostDebt';

/**
 * What hosts owe Akoste, as aggregates loaded and saved whole (ADR 161): one per host and currency, which storage keeps too, so that a
 * second debt opened at once for the same host and currency is refused as a conflict.
 */
export interface IHostDebtRepository {
  findByHost(hostId: string, currency: string): Promise<HostDebt | null>;
  save(debt: HostDebt): Promise<IResult<undefined>>;
}
