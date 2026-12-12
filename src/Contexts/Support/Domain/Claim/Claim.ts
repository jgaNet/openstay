import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ClaimAnsweredEvent, ClaimDecidedEvent, ClaimOpenedEvent } from './ClaimEvents';
import {
  ClaimAlreadyAnswered,
  ClaimAlreadyDecided,
  ClaimAlreadyOpen,
  ClaimWindowClosed,
  DamageAboveDeposit,
  DamageClaimTooLate,
  DecidedAmountNotAllowed,
  NoDepositHeld,
  NotTheOtherSide,
  StayDidNotTakePlace,
} from './ClaimExceptions';
import {
  checkAmount,
  checkAnswerText,
  checkDecidedAmount,
  checkDecisionNote,
  checkDecisionOutcome,
  checkDescription,
  isInClaimWindow,
} from './ClaimRules';
import {
  AnswerClaimInput,
  ClaimAnswer,
  ClaimDecision,
  ClaimKind,
  ClaimSnapshot,
  ClaimStatus,
  DecideClaimInput,
  DecisionOutcome,
  OpenClaimInput,
  OpenDamageClaimInput,
  OpenedBy,
} from './DTOs';

/**
 * A claim on a stay that took place (request 71): one side opens it, the other answers once, and an administrator decides once. The
 * claim is the consistency boundary of its own answer and decision; that a booking has one undecided claim at a time is a fact the
 * repository answers and the opening receives (`alreadyUndecided`). Its id is born here, when the claim is opened.
 */
export class Claim extends AggregateRoot {
  readonly #bookingId: string;
  readonly #kind: ClaimKind;
  readonly #openedBy: OpenedBy;
  readonly #openedById: string;
  readonly #amount: number;
  readonly #description: string;
  readonly #createdAt: string;
  #answer: ClaimAnswer | null;
  #decision: ClaimDecision | null;

  private constructor(id: Id, version: number, s: Omit<ClaimSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#bookingId = s.bookingId;
    this.#kind = s.kind ?? 'stay';
    this.#openedBy = s.openedBy;
    this.#openedById = s.openedById;
    this.#amount = s.amount;
    this.#description = s.description;
    this.#createdAt = s.createdAt;
    this.#answer = s.answer;
    this.#decision = s.decision;
  }

  /** Opens a claim on a stay that has begun, inside its window (from its check-in day), when the booking has no undecided claim. */
  static open(input: OpenClaimInput): IResult<Claim> {
    const amount = checkAmount(input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);
    const description = checkDescription(input.description);
    if (description.isFailure()) return Result.fail(description.error);
    if (!input.begun) return Result.fail(new StayDidNotTakePlace(input.bookingId));
    if (!isInClaimWindow(input.checkIn, input.checkOut, input.today))
      return Result.fail(new ClaimWindowClosed(input.bookingId));
    if (input.alreadyUndecided) return Result.fail(new ClaimAlreadyOpen(input.bookingId));

    const at = input.at.toISOString();
    const claim = new Claim(Id.generate(), 0, {
      bookingId: input.bookingId,
      kind: 'stay',
      openedBy: input.openedBy,
      openedById: input.openedById,
      amount: amount.data,
      description: description.data,
      createdAt: at,
      answer: null,
      decision: null,
    });
    claim.record(
      ClaimOpenedEvent.set({
        claimId: claim._id.value,
        bookingId: input.bookingId,
        kind: 'stay',
        openedBy: input.openedBy,
        amount: amount.data,
        at,
      }),
    );
    return Result.ok(claim);
  }

  /**
   * The host side claims a damage against the deposit an event venue holds (the event-venues storm): only a deposit held and not yet
   * claimed (NoDepositHeld), before the day it is released on (DamageClaimTooLate), never more than it holds (DamageAboveDeposit), when
   * the booking has no undecided claim. An administrator decides it as any claim.
   */
  static openForDamage(input: OpenDamageClaimInput): IResult<Claim> {
    const amount = checkAmount(input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);
    const description = checkDescription(input.description);
    if (description.isFailure()) return Result.fail(description.error);
    if (!input.deposit || !input.deposit.held) return Result.fail(new NoDepositHeld(input.bookingId));
    if (input.today >= input.deposit.releaseOn) return Result.fail(new DamageClaimTooLate(input.deposit.releaseOn));
    if (amount.data > input.deposit.amount)
      return Result.fail(new DamageAboveDeposit(amount.data, input.deposit.amount));
    if (input.alreadyUndecided) return Result.fail(new ClaimAlreadyOpen(input.bookingId));

    const at = input.at.toISOString();
    const claim = new Claim(Id.generate(), 0, {
      bookingId: input.bookingId,
      kind: 'damage',
      openedBy: 'host',
      openedById: input.openedById,
      amount: amount.data,
      description: description.data,
      createdAt: at,
      answer: null,
      decision: null,
    });
    claim.record(
      ClaimOpenedEvent.set({
        claimId: claim._id.value,
        bookingId: input.bookingId,
        kind: 'damage',
        openedBy: 'host',
        amount: amount.data,
        at,
      }),
    );
    return Result.ok(claim);
  }

  /** Rebuilds a claim from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ClaimSnapshot): Claim {
    const { id, version, ...rest } = snapshot;
    if (!Number.isInteger(rest.amount) || rest.amount < 1) throw new Error(`Corrupted claim ${id}`);
    return new Claim(new Id(id), version, rest);
  }

  /** The other side answers the claim, once. The side that opened it does not, and nothing answers a decided claim. */
  answer(input: AnswerClaimInput): IResult<string> {
    const claimId = this._id.value;
    if (this.#decision) return Result.fail(new ClaimAlreadyDecided(claimId));
    if (this.#answer) return Result.fail(new ClaimAlreadyAnswered(claimId));
    if (input.side === this.#openedBy) return Result.fail(new NotTheOtherSide(claimId));
    const text = checkAnswerText(input.text);
    if (text.isFailure()) return Result.fail(text.error);

    const at = input.at.toISOString();
    this.#answer = { text: text.data, by: input.by, at };
    this.record(ClaimAnsweredEvent.set({ claimId, bookingId: this.#bookingId, by: input.by, at }));
    return Result.ok(claimId);
  }

  /** An administrator decides the claim, once, with a note saying why. Nothing is paid here. */
  decide(input: DecideClaimInput): IResult<string> {
    const claimId = this._id.value;
    if (this.#decision) return Result.fail(new ClaimAlreadyDecided(claimId));
    const outcome = checkDecisionOutcome(input.outcome);
    if (outcome.isFailure()) return Result.fail(outcome.error);
    const note = checkDecisionNote(input.note);
    if (note.isFailure()) return Result.fail(note.error);
    const amount = this.#decidedAmount(outcome.data, input.amount);
    if (amount.isFailure()) return Result.fail(amount.error);

    const at = input.at.toISOString();
    this.#decision = { outcome: outcome.data, note: note.data, by: input.by, at, amount: amount.data };
    this.record(
      ClaimDecidedEvent.set({
        claimId,
        bookingId: this.#bookingId,
        kind: this.#kind,
        outcome: outcome.data,
        note: note.data,
        amount: amount.data,
        by: input.by,
        at,
      }),
    );
    return Result.ok(claimId);
  }

  /**
   * The amount a decision moves (request 72): a claim the traveller opened and decided for the traveller has one, and so has a damage
   * claim decided for the host, taken from the deposit (the event-venues storm); it is the amount given or else the claim's amount, from
   * 1 cent up to the claim's amount. Every other decision has none.
   */
  #decidedAmount(outcome: DecisionOutcome, given: number | null): IResult<number | null> {
    const eligible =
      this.#kind === 'damage' ? outcome === 'host' : outcome === 'traveller' && this.#openedBy === 'traveller';
    if (!eligible) {
      return given === null ? Result.ok(null) : Result.fail(new DecidedAmountNotAllowed(this._id.value));
    }
    if (given === null) return Result.ok(this.#amount);
    const checked = checkDecidedAmount(given, this.#amount);
    return checked.isFailure() ? Result.fail(checked.error) : Result.ok(checked.data);
  }

  get kind(): ClaimKind {
    return this.#kind;
  }

  get status(): ClaimStatus {
    if (this.#decision) return 'decided';
    return this.#answer ? 'answered' : 'open';
  }

  toSnapshot(): ClaimSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      bookingId: this.#bookingId,
      kind: this.#kind,
      openedBy: this.#openedBy,
      openedById: this.#openedById,
      amount: this.#amount,
      description: this.#description,
      createdAt: this.#createdAt,
      answer: this.#answer,
      decision: this.#decision,
    };
  }
}
