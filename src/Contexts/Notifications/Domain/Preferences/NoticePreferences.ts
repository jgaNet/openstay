import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NoticeKind } from '@Contexts/Notifications/Domain/Notice/DTOs';

import {
  DEFAULT_NOTICE_VALUES,
  isAlwaysOnNoticeKind,
  isSwitchableNoticeKind,
  SwitchableNoticeKind,
  SwitchableNoticeValues,
} from './DTOs';
import { NoticePreferencesSetEvent } from './NoticePreferencesEvents';
import { NoticeKindAlwaysOn, NoticeValueNotBoolean, UnknownNoticeKind } from './NoticePreferencesExceptions';

/** The preferences of one account as they are kept: the value of each switchable kind. */
export interface NoticePreferencesSnapshot {
  id: string;
  accountId: string;
  values: SwitchableNoticeValues;
  version: number;
}

/**
 * The notice preferences of one account (request 75): which of the switchable kinds of notice it has turned off. Every kind is on
 * until its account turns it off. The kinds about payments and security are always on, so no change can turn them off.
 *
 * The aggregate is kept per account; an account that has never changed anything has the defaults, which are not stored until it does.
 */
export class NoticePreferences extends AggregateRoot {
  readonly #accountId: string;
  #values: SwitchableNoticeValues;

  private constructor(id: Id, version: number, accountId: string, values: SwitchableNoticeValues) {
    super(id, version);
    this.#accountId = accountId;
    this.#values = values;
  }

  /** The preferences an account has before it changes any: every switchable kind on. It generates its own id. */
  static defaultsFor(accountId: string): NoticePreferences {
    return new NoticePreferences(Id.generate(), 0, accountId, { ...DEFAULT_NOTICE_VALUES });
  }

  /** Rebuilds the preferences from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: NoticePreferencesSnapshot): NoticePreferences {
    const { id, version, accountId, values } = snapshot;
    const corrupted = !values || Object.values(values).some(value => typeof value !== 'boolean');
    if (corrupted) throw new Error(`Corrupted notice preferences ${id}`);
    return new NoticePreferences(new Id(id), version, accountId, { ...values });
  }

  /**
   * Applies a change: each kind it names takes its value, and the kinds it does not name keep theirs. Every name and value is checked
   * before any is applied, so a refused change changes nothing, not even the other kinds it named. A switchable kind is on or off; an
   * always-on kind may be named as on (nothing changes) but never off.
   */
  set(changes: Record<string, unknown>): IResult<undefined> {
    const named: Partial<Record<SwitchableNoticeKind, boolean>> = {};
    for (const [kind, value] of Object.entries(changes)) {
      if (isAlwaysOnNoticeKind(kind)) {
        if (typeof value !== 'boolean') return Result.fail(new NoticeValueNotBoolean(kind));
        if (!value) return Result.fail(new NoticeKindAlwaysOn(kind));
        continue;
      }
      if (!isSwitchableNoticeKind(kind)) return Result.fail(new UnknownNoticeKind(kind));
      if (typeof value !== 'boolean') return Result.fail(new NoticeValueNotBoolean(kind));
      named[kind] = value;
    }

    if (Object.keys(named).length === 0) return Result.ok();
    this.#values = { ...this.#values, ...named };
    this.record(NoticePreferencesSetEvent.set({ accountId: this.#accountId, changes: named }));
    return Result.ok();
  }

  /**
   * Whether a notice of `kind` is sent to this account. The decision is made when the notice arises: a kind the account has turned off
   * is not owed at all, so it is never sent, not even after the kind is turned on again.
   */
  allows(kind: NoticeKind): boolean {
    return isSwitchableNoticeKind(kind) ? this.#values[kind] : true;
  }

  get accountId(): string {
    return this.#accountId;
  }

  toSnapshot(): NoticePreferencesSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId,
      values: { ...this.#values },
      version: this.version,
    };
  }
}
