import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { nightOf } from '@Contexts/Booking/Domain/Night';
import { GUEST_NAME_KEPT_YEARS } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

import { EraseOutsideGuestsCommandEvent } from './EraseOutsideGuestsCommandEvent';

/**
 * The sweep that erases the guests' names of the stays taken elsewhere three years after they ended, at the clock's time (the
 * outside-stays storm): each stay decides whether its time has come, and records OutsideGuestErased; the stay and its figures stay.
 * Answers how many names were erased.
 */
export class EraseOutsideGuestsCommandHandler extends CommandHandler<EraseOutsideGuestsCommandEvent> {
  constructor(
    private readonly stays: IOutsideStayRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: EraseOutsideGuestsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    // A stay that ended on this day three years ago, or before, may be due: the stay itself says whether it is.
    const day = new Date(at.getTime());
    day.setUTCFullYear(day.getUTCFullYear() - GUEST_NAME_KEPT_YEARS);

    let erased = 0;
    for (const stay of await this.stays.findKeepingGuestEndedBy(nightOf(day))) {
      if (!stay.eraseGuestWhenDue(at)) continue;
      const saved = await this.stays.save(stay);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(stay, context);
      erased += 1;
    }
    return Result.ok({ erased });
  }
}
