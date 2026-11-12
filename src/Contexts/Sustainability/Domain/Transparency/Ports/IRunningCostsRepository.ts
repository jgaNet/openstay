import { IResult } from '@Architecture/Domain';

import { RunningCosts } from '@Contexts/Sustainability/Domain/Transparency/RunningCosts';

/**
 * The running costs in storage, read as the aggregates they make and saved at the version they were read at (CONC-OPTIMISTIC). A month has
 * one; `findByMonth` answers nothing for a month with none.
 */
export interface IRunningCostsRepository {
  findByMonth(month: string): Promise<RunningCosts | undefined>;
  save(costs: RunningCosts): Promise<IResult<undefined>>;
}
