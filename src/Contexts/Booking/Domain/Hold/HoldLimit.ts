import { IResult, Result } from '@Architecture/Domain';

import { HoldLimitReached } from '@Contexts/Booking/Domain/Hold/HoldExceptions';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

/** The most holds a traveller may have running at once. */
export const MAX_RUNNING_HOLDS = 3;

/**
 * The rule that a traveller holds at most three stays at a time. It counts the holds running at the moment and refuses
 * one more. It is checked, then the hold is written by the handler, without a lock: two simultaneous holds may both pass
 * the count, a window the product accepted (docs/adr/0021-holds-and-the-nights-they-hold.md).
 */
export class HoldLimit {
  constructor(private readonly holds: IHoldRepository) {}

  async check(travellerId: string, at: Date = new Date()): Promise<IResult<unknown>> {
    const running = await this.holds.countRunningFor(travellerId, at);
    if (running < MAX_RUNNING_HOLDS) return Result.ok();
    return Result.fail(new HoldLimitReached({ travellerId, limit: MAX_RUNNING_HOLDS }));
  }
}
