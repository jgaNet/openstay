import { IResult } from '@Architecture/Domain';

import { ActingSession } from '@Contexts/Accounts/Domain/ActingSession/ActingSession';

/**
 * The acting sessions as aggregates: loaded and saved whole (ADR 124). It answers the one fact the rule of one session at a time
 * needs from the collection: the administrator's session open at a time, if any.
 */
export interface IActingSessions {
  findById(id: string): Promise<ActingSession | null>;
  /** The administrator's session open at `at` (not ended, before its end), or null when none is. */
  findOpenOf(administratorId: string, at: Date): Promise<ActingSession | null>;
  save(session: ActingSession): Promise<IResult<undefined>>;
}
