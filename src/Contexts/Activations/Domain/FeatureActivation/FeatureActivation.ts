import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { Beneficiary, beneficiaryOf, keyOf, sameBeneficiary } from './Beneficiary';
import { ActivationStatus, Decision, FeatureActivationSnapshot } from './DTOs';
import {
  FeatureBeneficiaryAddedEvent,
  FeatureBeneficiaryRemovedEvent,
  FeatureOpenedEvent,
  FeatureReservationEndingEvent,
  FeatureReservationExtendedEvent,
  FeatureReservedEvent,
} from './FeatureActivationEvents';
import {
  AlreadyBeneficiary,
  BeneficiaryRequired,
  FeatureAlreadyOpen,
  FeatureAlreadyReserved,
  InvalidBeneficiary,
  InvalidReservationEnd,
  NotABeneficiary,
  ReservationEndNotInFuture,
  ReservationEndNotLater,
  ReservationTooLong,
} from './FeatureActivationExceptions';

/** A reservation lasts this many months at most from the decision that sets or extends its end (the feature-reservations storm). */
export const RESERVATION_MAX_MONTHS = 12;

/** Its beneficiaries are told this many days before a reservation ends. */
export const ENDING_NOTICE_DAYS = 30;

const DAY_MS = 86_400_000;

/** How a feature stands at an instant: never reserved, reserved until its date, or open to everyone for good. */
export type ActivationState = 'unreserved' | 'reserved' | 'open';

/** What an administrator sends to reserve a feature: the beneficiaries and the end, as the client wrote them. */
export interface Reservation extends Decision {
  feature: string;
  beneficiaries: unknown;
  until: unknown;
}

/**
 * The activation of one reservable feature (ADR 219), keyed by the feature's name, which the code declared it by: there is one per
 * feature, made when an administrator first reserves it (or opens it for good). It is reserved to some organisations and accounts
 * until one end date they share, at most twelve months after the decision that set or extended it; at that date it is open to
 * everyone with nothing to do, and an administrator may open it earlier. Open is for good: an open feature is never reserved again.
 * A reservation whose beneficiaries were all taken out is open to nobody until its date.
 *
 * Every time it is asked about is given, at the one clock (DOMAIN-ONE-CLOCK): a date passed reads open before the sweep says so.
 */
export class FeatureActivation extends AggregateRoot {
  #status: ActivationStatus;
  #beneficiaries: Beneficiary[];
  #until: string | null;
  #noticedFor: string | null;
  #openedAt: string | null;

  private constructor(id: Id, version: number, state: Omit<FeatureActivationSnapshot, 'feature' | 'version'>) {
    super(id, version);
    this.#status = state.status;
    this.#beneficiaries = state.beneficiaries;
    this.#until = state.until;
    this.#noticedFor = state.noticedFor;
    this.#openedAt = state.openedAt;
  }

  /**
   * Reserves a feature never reserved: to at least one beneficiary, each named once, until an end in the future and twelve months
   * from `at` at the latest. Records FeatureReserved. Whether each beneficiary exists is Accounts' to say, asked by the handler.
   */
  static create(reservation: Reservation): IResult<FeatureActivation> {
    const beneficiaries = FeatureActivation.#beneficiariesOf(reservation.beneficiaries);
    if (beneficiaries.isFailure()) return Result.fail(beneficiaries.error);
    const until = FeatureActivation.#endOf(reservation.until, reservation.at);
    if (until.isFailure()) return Result.fail(until.error);

    const activation = new FeatureActivation(new Id(reservation.feature), 0, {
      status: 'reserved',
      beneficiaries: beneficiaries.data,
      until: until.data,
      noticedFor: null,
      openedAt: null,
    });
    activation.record(
      FeatureReservedEvent.set({
        feature: reservation.feature,
        beneficiaries: beneficiaries.data,
        until: until.data,
        adminId: reservation.adminId,
        at: reservation.at.toISOString(),
      }),
    );
    return Result.ok(activation);
  }

  /**
   * Opens a feature never reserved to everyone, for good, as an administrator decides: it may then never be reserved. Records
   * FeatureOpened.
   */
  static openNeverReserved(feature: string, decision: Decision): FeatureActivation {
    const at = decision.at.toISOString();
    const activation = new FeatureActivation(new Id(feature), 0, {
      status: 'open',
      beneficiaries: [],
      until: null,
      noticedFor: null,
      openedAt: at,
    });
    activation.record(FeatureOpenedEvent.set({ feature, adminId: decision.adminId, at }));
    return activation;
  }

  /** Rebuilds an activation from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: FeatureActivationSnapshot): FeatureActivation {
    if (snapshot.status !== 'reserved' && snapshot.status !== 'open') {
      throw new Error(`A feature activation is reserved or open, not ${String(snapshot.status)}`);
    }
    if (snapshot.status === 'reserved' && snapshot.until === null) {
      throw new Error(`The reservation of ${snapshot.feature} has no end`);
    }
    return new FeatureActivation(new Id(snapshot.feature), snapshot.version, {
      status: snapshot.status,
      beneficiaries: snapshot.beneficiaries.map(each => ({ ...each })),
      until: snapshot.until,
      noticedFor: snapshot.noticedFor,
      openedAt: snapshot.openedAt,
    });
  }

  get feature(): string {
    return this._id.value;
  }

  get beneficiaries(): Beneficiary[] {
    return this.#beneficiaries.map(each => ({ ...each }));
  }

  /** How the feature stands at `at`: reserved until its date, open from it. */
  stateAt(at: Date): ActivationState {
    return this.#isOpenAt(at) ? 'open' : 'reserved';
  }

  /** A feature that exists has been reserved once: reserving it again is refused, as open or as reserved. */
  reserve(decision: Decision): IResult<FeatureActivation> {
    if (this.#isOpenAt(decision.at)) return Result.fail(new FeatureAlreadyOpen(this.feature));
    return Result.fail(new FeatureAlreadyReserved(this.feature));
  }

  /** Adds a beneficiary to the running reservation, which it shares the end of. Records FeatureBeneficiaryAdded. */
  addBeneficiary(raw: unknown, decision: Decision): IResult<Beneficiary> {
    if (this.#isOpenAt(decision.at)) return Result.fail(new FeatureAlreadyOpen(this.feature));
    const beneficiary = beneficiaryOf(raw);
    if (beneficiary.isFailure()) return beneficiary;
    if (this.#beneficiaries.some(each => sameBeneficiary(each, beneficiary.data))) {
      return Result.fail(new AlreadyBeneficiary(beneficiary.data));
    }

    this.#beneficiaries = [...this.#beneficiaries, beneficiary.data];
    this.record(
      FeatureBeneficiaryAddedEvent.set({
        feature: this.feature,
        beneficiary: beneficiary.data,
        adminId: decision.adminId,
        at: decision.at.toISOString(),
      }),
    );
    return Result.ok(beneficiary.data);
  }

  /**
   * Takes a beneficiary out of the running reservation (a contract broken). The last one taken out leaves the feature open to nobody
   * until its date. Records FeatureBeneficiaryRemoved.
   */
  removeBeneficiary(beneficiary: Beneficiary, decision: Decision): IResult<undefined> {
    if (this.#isOpenAt(decision.at)) return Result.fail(new FeatureAlreadyOpen(this.feature));
    if (!this.#beneficiaries.some(each => sameBeneficiary(each, beneficiary))) {
      return Result.fail(new NotABeneficiary(beneficiary));
    }

    this.#beneficiaries = this.#beneficiaries.filter(each => !sameBeneficiary(each, beneficiary));
    this.record(
      FeatureBeneficiaryRemovedEvent.set({
        feature: this.feature,
        beneficiary: { ...beneficiary },
        adminId: decision.adminId,
        at: decision.at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * Extends the running reservation to a later end, held to twelve months from this decision's own date. Its beneficiaries are told
   * again thirty days before the new end. Records FeatureReservationExtended.
   */
  extend(raw: unknown, decision: Decision): IResult<undefined> {
    if (this.#isOpenAt(decision.at)) return Result.fail(new FeatureAlreadyOpen(this.feature));
    const until = FeatureActivation.#endOf(raw, decision.at);
    if (until.isFailure()) return until;
    const from = this.#until!;
    if (Date.parse(until.data) <= Date.parse(from)) return Result.fail(new ReservationEndNotLater(until.data, from));

    this.#until = until.data;
    this.record(
      FeatureReservationExtendedEvent.set({
        feature: this.feature,
        from,
        until: until.data,
        adminId: decision.adminId,
        at: decision.at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Opens the feature to everyone at once, for good, for every beneficiary. Records FeatureOpened. */
  open(decision: Decision): IResult<undefined> {
    if (this.#isOpenAt(decision.at)) return Result.fail(new FeatureAlreadyOpen(this.feature));
    const at = decision.at.toISOString();
    this.#status = 'open';
    this.#openedAt = at;
    this.record(FeatureOpenedEvent.set({ feature: this.feature, adminId: decision.adminId, at }));
    return Result.ok();
  }

  /**
   * What the leader's sweep finds at `at`: a reservation whose date passed opens, at that date (FeatureOpened, by nobody); one that
   * ends within thirty days and was not told for that date is told (FeatureReservationEnding), once per end date. Answers whether it
   * recorded anything, and so is to be saved.
   */
  sweep(at: Date): boolean {
    if (this.#status === 'open') return false;
    const until = this.#until!;
    const end = Date.parse(until);
    if (end <= at.getTime()) {
      this.#status = 'open';
      this.#openedAt = until;
      this.record(FeatureOpenedEvent.set({ feature: this.feature, adminId: null, at: until }));
      return true;
    }
    if (this.#noticedFor === until || end - ENDING_NOTICE_DAYS * DAY_MS > at.getTime()) return false;
    this.#noticedFor = until;
    this.record(
      FeatureReservationEndingEvent.set({
        feature: this.feature,
        beneficiaries: this.beneficiaries,
        until,
        at: at.toISOString(),
      }),
    );
    return true;
  }

  toSnapshot(): FeatureActivationSnapshot {
    return {
      feature: this.feature,
      version: this.version,
      status: this.#status,
      beneficiaries: this.beneficiaries,
      until: this.#until,
      noticedFor: this.#noticedFor,
      openedAt: this.#openedAt,
    };
  }

  #isOpenAt(at: Date): boolean {
    return this.#status === 'open' || Date.parse(this.#until!) <= at.getTime();
  }

  /** At least one beneficiary, each well formed; one named twice is one. */
  static #beneficiariesOf(raw: unknown): IResult<Beneficiary[]> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidBeneficiary(raw));
    const kept = new Map<string, Beneficiary>();
    for (const each of raw) {
      const beneficiary = beneficiaryOf(each);
      if (beneficiary.isFailure()) return Result.fail(beneficiary.error);
      kept.set(keyOf(beneficiary.data), beneficiary.data);
    }
    if (kept.size === 0) return Result.fail(new BeneficiaryRequired());
    return Result.ok([...kept.values()]);
  }

  /** An end read as an ISO 8601 date, after `at` and no later than twelve months after it; answered as an instant. */
  static #endOf(raw: unknown, at: Date): IResult<string> {
    const end = typeof raw === 'string' ? new Date(raw) : new Date(Number.NaN);
    if (Number.isNaN(end.getTime())) return Result.fail(new InvalidReservationEnd(raw));
    const until = end.toISOString();
    if (end.getTime() <= at.getTime()) return Result.fail(new ReservationEndNotInFuture(until));
    const latest = new Date(at.getTime());
    latest.setUTCMonth(latest.getUTCMonth() + RESERVATION_MAX_MONTHS);
    if (end.getTime() > latest.getTime()) return Result.fail(new ReservationTooLong(until, latest.toISOString()));
    return Result.ok(until);
  }
}
