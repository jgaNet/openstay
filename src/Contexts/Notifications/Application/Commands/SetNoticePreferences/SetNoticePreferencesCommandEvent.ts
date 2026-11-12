import { CommandEvent } from '@Architecture/Domain';

export interface SetNoticePreferencesPayload {
  /** The kinds the change names, each with `true` or `false`. The kinds it does not name keep their values. */
  changes: Record<string, unknown>;
}

/** A signed-in account changes some of its notice preferences (request 75). */
export class SetNoticePreferencesCommandEvent extends CommandEvent<SetNoticePreferencesPayload> {}
