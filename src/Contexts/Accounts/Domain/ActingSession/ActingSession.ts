import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ActingReason } from './ActingReason';
import { ActingEndedEvent, ActingStartedEvent } from './ActingSessionEvents';
import {
  ActingNeedsTwoFactor,
  ActingSessionEnded,
  AlreadyActing,
  CannotActAsAnAdministrator,
  NotYourActingSession,
} from './ActingSessionExceptions';

export interface ActingSessionSnapshot {
  id: string;
  administratorId: string;
  accountId: string;
  reason: string;
  startedAt: string;
  endsAt: string;
  /** When the administrator ended it, null while they have not: a session past its end is closed all the same. */
  endedAt: string | null;
  version: number;
}

/**
 * What the handler found out before a session is started, for the rules to decide on (ADR 124): whether the administrator's own
 * account has two-factor authentication on, whether the account to act as is an administrator's, and whether the administrator
 * has a session open already. Facts of other aggregates and of the collection, given as plain values.
 */
export interface ActingGuards {
  administratorHasTwoFactor: boolean;
  accountIsAdministrator: boolean;
  alreadyActing: boolean;
}

/**
 * An administrator acting as an account (ADR 124): for an hour from its start, for a reason, and the administrator's only open
 * session. While it is open, a token of the session is the account's, and names the administrator; ended by its administrator, or
 * past its hour, it is closed for good, and its token proves nothing.
 */
export class ActingSession extends AggregateRoot {
  /** How long a session lasts once started: an hour (ADR 124). */
  static readonly DURATION_MS = 60 * 60 * 1000;

  readonly #administratorId: Id;
  readonly #accountId: Id;
  readonly #reason: ActingReason;
  readonly #startedAt: Date;
  readonly #endsAt: Date;
  #endedAt: Date | null;

  private constructor(
    id: Id,
    administratorId: Id,
    accountId: Id,
    reason: ActingReason,
    startedAt: Date,
    endsAt: Date,
    endedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#administratorId = administratorId;
    this.#accountId = accountId;
    this.#reason = reason;
    this.#startedAt = startedAt;
    this.#endsAt = endsAt;
    this.#endedAt = endedAt;
  }

  /**
   * An administrator starts acting as an account, at `at`, for an hour. Refused without two-factor authentication on their own
   * account (ActingNeedsTwoFactor), for a reason that is not 10 to 500 characters (InvalidActingReason), as another administrator
   * (CannotActAsAnAdministrator), and while another session of theirs is open (AlreadyActing). Records `ActingStarted`.
   */
  static startActing({
    administratorId,
    accountId,
    reason,
    at,
    guards,
  }: {
    administratorId: Id;
    accountId: Id;
    reason: string;
    at: Date;
    guards: ActingGuards;
  }): IResult<ActingSession> {
    if (!guards.administratorHasTwoFactor) return Result.fail(new ActingNeedsTwoFactor());
    const given = ActingReason.create(reason);
    if (given.isFailure()) return given;
    if (guards.accountIsAdministrator) return Result.fail(new CannotActAsAnAdministrator());
    if (guards.alreadyActing) return Result.fail(new AlreadyActing());

    const endsAt = new Date(at.getTime() + ActingSession.DURATION_MS);
    const session = new ActingSession(Id.generate(), administratorId, accountId, given.data, at, endsAt, null, 0);
    session.record(
      ActingStartedEvent.set({
        sessionId: session._id.value,
        administratorId: administratorId.value,
        accountId: accountId.value,
        reason: given.data.value,
        startedAt: at.toISOString(),
        endsAt: endsAt.toISOString(),
      }),
    );
    return Result.ok(session);
  }

  /** Rebuilds a session from storage. It records nothing, and throws on a reason or a time it cannot read. */
  static fromSnapshot(snapshot: ActingSessionSnapshot): ActingSession {
    const time = (field: 'startedAt' | 'endsAt' | 'endedAt'): Date | null => {
      const raw = snapshot[field];
      if (raw === null) return null;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) throw new Error(`ActingSession ${snapshot.id} holds an invalid ${field}`);
      return date;
    };
    const reason = ActingReason.create(snapshot.reason);
    if (reason.isFailure()) throw new Error(`ActingSession ${snapshot.id} holds an invalid reason`);
    const startedAt = time('startedAt');
    const endsAt = time('endsAt');
    if (!startedAt || !endsAt) throw new Error(`ActingSession ${snapshot.id} holds no start or end`);

    return new ActingSession(
      new Id(snapshot.id),
      new Id(snapshot.administratorId),
      new Id(snapshot.accountId),
      reason.data,
      startedAt,
      endsAt,
      time('endedAt'),
      snapshot.version,
    );
  }

  /**
   * The administrator ends the session at `at`: refused to anyone else (NotYourActingSession), and once it is over, ended already or
   * past its hour (ActingSessionEnded). Records `ActingEnded`.
   */
  endActing({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#administratorId.equals(by)) return Result.fail(new NotYourActingSession());
    if (!this.isOpenAt(at)) return Result.fail(new ActingSessionEnded());

    this.#endedAt = at;
    this.record(
      ActingEndedEvent.set({
        sessionId: this._id.value,
        administratorId: this.#administratorId.value,
        accountId: this.#accountId.value,
        reason: this.#reason.value,
        endedAt: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Whether the session is open at `at`: not ended by its administrator, and before its end. */
  isOpenAt(at: Date): boolean {
    return this.#endedAt === null && at.getTime() < this.#endsAt.getTime();
  }

  get administratorId(): Id {
    return this.#administratorId;
  }

  get accountId(): Id {
    return this.#accountId;
  }

  get endsAt(): Date {
    return this.#endsAt;
  }

  get endedAt(): Date | null {
    return this.#endedAt;
  }

  toSnapshot(): ActingSessionSnapshot {
    return {
      id: this._id.value,
      administratorId: this.#administratorId.value,
      accountId: this.#accountId.value,
      reason: this.#reason.value,
      startedAt: this.#startedAt.toISOString(),
      endsAt: this.#endsAt.toISOString(),
      endedAt: this.#endedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
