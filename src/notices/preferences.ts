import type { Database } from '../database';
import { Refusal } from '../errors';

/** The kinds of notice an account may turn off, each for itself: a host's notice of a booking, and a notice of a message. */
export const TOGGLEABLE_NOTICE_KINDS = ['booking-confirmed', 'booking-requested', 'message'] as const;
/** The kinds that are always on: a booking the platform cancelled (it is about money), and an email to verify (it is about safety). */
export const ALWAYS_ON_NOTICE_KINDS = ['booking-cancelled', 'email-verification'] as const;
/** Every kind of notice, as the preferences answer them. */
export const NOTICE_KINDS = [...TOGGLEABLE_NOTICE_KINDS, ...ALWAYS_ON_NOTICE_KINDS] as const;

export type ToggleableNoticeKind = (typeof TOGGLEABLE_NOTICE_KINDS)[number];
export type NoticeKind = (typeof NOTICE_KINDS)[number];
/** An account's preferences: each kind of notice with its value. */
export type NoticePreferences = Record<NoticeKind, boolean>;

function isToggleable(kind: string): kind is ToggleableNoticeKind {
  return (TOGGLEABLE_NOTICE_KINDS as readonly string[]).includes(kind);
}

/**
 * Checks a change to the notice preferences (request 75): an object naming kinds of notice, each with `true` or `false`. A kind
 * that does not exist, a value that is not a boolean, or `false` for an always-on kind refuses the whole change (422). Returns
 * the changes to make, for the toggleable kinds only; an always-on kind named `true` changes nothing.
 */
export function checkNoticeChanges(input: unknown): [ToggleableNoticeKind, boolean][] {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Refusal(422, 'the notices are named by kind, each with true or false');
  }
  const changes: [ToggleableNoticeKind, boolean][] = [];
  for (const [kind, value] of Object.entries(input)) {
    if (!(NOTICE_KINDS as readonly string[]).includes(kind)) {
      throw new Refusal(422, `unknown notice kind: ${kind}`);
    }
    if (typeof value !== 'boolean') {
      throw new Refusal(422, `${kind} is true or false`);
    }
    if (isToggleable(kind)) {
      changes.push([kind, value]);
    } else if (!value) {
      throw new Refusal(422, `${kind} cannot be turned off`);
    }
  }
  return changes;
}

/** The notice preferences of the accounts: which kinds each one has turned off. */
export class NoticePreferenceStore {
  constructor(private readonly database: Database) {}

  /** Whether a notice of `kind` is on for `accountId`: always for an always-on kind, otherwise unless the account turned it off. */
  async isOn(accountId: string, kind: NoticeKind): Promise<boolean> {
    if (!isToggleable(kind)) {
      return true;
    }
    const row = (await this.database
      .prepare('SELECT enabled FROM notice_preferences WHERE account_id = ? AND kind = ?')
      .get(accountId, kind)) as { enabled: boolean } | undefined;
    return row === undefined ? true : row.enabled;
  }

  /** Every kind of notice with its value for `accountId`: on unless turned off. */
  async of(accountId: string): Promise<NoticePreferences> {
    const answer = Object.fromEntries(NOTICE_KINDS.map(kind => [kind, true])) as NoticePreferences;
    const rows = (await this.database
      .prepare('SELECT kind, enabled FROM notice_preferences WHERE account_id = ?')
      .all(accountId)) as { kind: string; enabled: boolean }[];
    for (const row of rows) {
      if (isToggleable(row.kind)) {
        answer[row.kind] = row.enabled;
      }
    }
    return answer;
  }

  /**
   * Applies a change to the preferences of `accountId`, all of it or none, and answers the preferences after it. The kinds it
   * does not name keep their value. Refused (422) when the change is not checkable (see `checkNoticeChanges`).
   */
  async change(accountId: string, input: unknown): Promise<NoticePreferences> {
    const changes = checkNoticeChanges(input);
    if (changes.length > 0) {
      await this.database.transaction(async () => {
        for (const [kind, enabled] of changes) {
          await this.database
            .prepare(
              'INSERT INTO notice_preferences (account_id, kind, enabled) VALUES (?, ?, ?) ' +
                'ON CONFLICT (account_id, kind) DO UPDATE SET enabled = EXCLUDED.enabled',
            )
            .run(accountId, kind, enabled);
        }
      });
    }
    return this.of(accountId);
  }
}
