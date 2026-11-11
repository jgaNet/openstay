import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  AccountWatchSnapshot,
  CancellationInput,
  CancellationSnapshot,
  FirstMessageInput,
  FirstMessageSnapshot,
  FlagKind,
  FlagSnapshot,
} from './DTOs';
import { AccountFlaggedEvent } from './AccountWatchEvents';

const HOUR_MS = 3_600_000;

/** More than 3 cancellations as a traveller in 24 hours: the fourth in the 24 hours up to one flags the account. */
const CANCELLATIONS = { window: 24 * HOUR_MS, flagsAt: 4 };
/** The same first message to more than 5 hosts in an hour: the sixth host in the hour up to one flags the account. */
const SAME_MESSAGE = { window: HOUR_MS, flagsAt: 6 };

/**
 * What Moderation keeps of one account's behaviour, from the facts it receives (feature 68, ADR 71): the bookings it cancelled as a
 * traveller and the first messages of the conversations it started, as long as they can still count, and the flags they raised. A
 * flag decides nothing; at most one of each kind is raised per day (UTC), and the watch's version lets one of two facts told at the same
 * moment win, so the other is counted on what the first wrote. Its id is born here.
 */
export class AccountWatch extends AggregateRoot {
  readonly #accountId: string;
  #cancellations: CancellationSnapshot[];
  #firstMessages: FirstMessageSnapshot[];
  #flags: FlagSnapshot[];

  private constructor(
    id: Id,
    accountId: string,
    cancellations: CancellationSnapshot[],
    firstMessages: FirstMessageSnapshot[],
    flags: FlagSnapshot[],
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#cancellations = cancellations;
    this.#firstMessages = firstMessages;
    this.#flags = flags;
  }

  /** Starts watching an account that has done nothing yet. */
  static watch(accountId: string): AccountWatch {
    return new AccountWatch(Id.generate(), accountId, [], [], [], 0);
  }

  /** Rebuilds a watch from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: AccountWatchSnapshot): AccountWatch {
    const instants = [...snapshot.cancellations, ...snapshot.firstMessages, ...snapshot.flags].map(each => each.at);
    if (!snapshot.accountId || instants.some(at => Number.isNaN(Date.parse(at)))) {
      throw new Error(`Corrupted account watch ${snapshot.id}`);
    }
    return new AccountWatch(
      new Id(snapshot.id),
      snapshot.accountId,
      [...snapshot.cancellations],
      [...snapshot.firstMessages],
      [...snapshot.flags],
      snapshot.version,
    );
  }

  get accountId(): string {
    return this.#accountId;
  }

  /**
   * The account cancelled a booking as its traveller. At the cancellation that makes 4 or more different bookings cancelled in the 24
   * hours up to it, the account is flagged `many-cancellations`, unless it already was that day.
   */
  noteCancellation(input: CancellationInput): IResult<undefined> {
    const at = input.at.getTime();
    if (!this.#cancellations.some(each => each.bookingId === input.bookingId)) {
      this.#cancellations = [...this.#cancellations, { bookingId: input.bookingId, at: input.at.toISOString() }];
    }
    const counted = this.#cancellations.filter(each => within(each.at, at, CANCELLATIONS.window)).length;
    const flag = counted >= CANCELLATIONS.flagsAt ? this.#raise('many-cancellations', input.at) : null;
    if (flag)
      this.record(
        AccountFlaggedEvent.set({ flagId: flag.id, accountId: this.#accountId, kind: flag.kind, at: flag.at }),
      );
    this.#cancellations = this.#cancellations.filter(each => Date.parse(each.at) > at - CANCELLATIONS.window * 2);
    return Result.ok();
  }

  /**
   * The account started a conversation with the host of a listing. At the first message that makes 6 or more different hosts written
   * the same text, exactly, as a first message in the hour up to it, the account is flagged `same-message`, unless it already was that
   * day. Two listings of one host are one host.
   */
  noteConversation(input: FirstMessageInput): IResult<undefined> {
    const at = input.at.getTime();
    if (!this.#firstMessages.some(each => each.conversationId === input.conversationId)) {
      this.#firstMessages = [
        ...this.#firstMessages,
        { conversationId: input.conversationId, hostId: input.hostId, text: input.text, at: input.at.toISOString() },
      ];
    }
    const hosts = new Set(
      this.#firstMessages
        .filter(each => each.text === input.text && within(each.at, at, SAME_MESSAGE.window))
        .map(each => each.hostId),
    );
    const flag = hosts.size >= SAME_MESSAGE.flagsAt ? this.#raise('same-message', input.at) : null;
    if (flag)
      this.record(
        AccountFlaggedEvent.set({ flagId: flag.id, accountId: this.#accountId, kind: flag.kind, at: flag.at }),
      );
    this.#firstMessages = this.#firstMessages.filter(each => Date.parse(each.at) > at - SAME_MESSAGE.window * 2);
    return Result.ok();
  }

  toSnapshot(): AccountWatchSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      accountId: this.#accountId,
      cancellations: [...this.#cancellations],
      firstMessages: [...this.#firstMessages],
      flags: [...this.#flags],
    };
  }

  /**
   * Raises a flag of the kind at the instant, once per day (UTC): a flag of the kind on that day already is enough, and none is raised.
   * Returns the flag raised, for the behaviour to record.
   */
  #raise(kind: FlagKind, at: Date): FlagSnapshot | null {
    const day = dayOf(at.toISOString());
    if (this.#flags.some(each => each.kind === kind && dayOf(each.at) === day)) return null;
    const flag: FlagSnapshot = { id: Id.generate().value, kind, at: at.toISOString() };
    this.#flags = [...this.#flags, flag];
    return flag;
  }
}

/** The day (UTC) of an ISO 8601 instant, `YYYY-MM-DD`. */
function dayOf(instant: string): string {
  return new Date(instant).toISOString().slice(0, 10);
}

/** Whether the instant is in the window up to `until`: after `until - window`, and not after `until`. */
function within(instant: string, until: number, window: number): boolean {
  const t = Date.parse(instant);
  return t > until - window && t <= until;
}
