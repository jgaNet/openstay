import { IResult, Result } from '@Architecture/Domain';

import { TooManyHolds } from '@Contexts/Booking/Domain/Hold/HoldExceptions';

/** A traveller holds at most this many stays at a time (ADR 24). */
export const MAX_HOLDS_PER_TRAVELLER = 3;

/**
 * The domain service of the limit on holds: a rule about the whole collection of a traveller's holds, which the handler counts
 * through the holds port and checks here before it writes the new hold. The window in which two simultaneous holds both pass
 * is accepted (ADR 24).
 */
export class HoldLimit {
  static check(runningHolds: number): IResult<unknown> {
    if (runningHolds >= MAX_HOLDS_PER_TRAVELLER) return Result.fail(new TooManyHolds());
    return Result.ok();
  }
}
