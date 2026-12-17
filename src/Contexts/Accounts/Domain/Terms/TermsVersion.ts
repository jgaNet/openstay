import { AggregateRoot, DomainEvent, Id, IResult, Result, ValueObject } from '@Architecture/Domain';

import { MalformedEffectiveAt, MalformedTermsVersion, TermsNoticeTooShort, TermsTextLength } from './TermsExceptions';

/** A version name: 1 to 20 letters, digits, dots or dashes (request 98). Kept as given. */
const VERSION_NAME = /^[A-Za-z0-9.-]{1,20}$/;

/** The text of a version: 1 to 100,000 characters (request 98). */
const TEXT_LIMIT = 100_000;

/** A new version is announced at least fifteen days before it takes effect, while another is in force (terms, article 4.2). */
export const TERMS_NOTICE_DAYS = 15;
const DAY_MS = 86_400_000;

/** An ISO 8601 date (`2027-01-15`, midnight UTC) or instant with its zone (`2027-01-15T09:00:00Z`, `…+01:00`). */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** The instant a version takes effect, read from what the administrator gave. */
function instantOf(effectiveAt: string): IResult<Date> {
  const at = new Date(effectiveAt);
  if (!ISO_INSTANT.test(effectiveAt) || Number.isNaN(at.getTime())) {
    return Result.fail(new MalformedEffectiveAt(effectiveAt));
  }
  return Result.ok(at);
}

export class TermsVersionName extends ValueObject<string> {
  static create(name: string): IResult<TermsVersionName> {
    if (!VERSION_NAME.test(name)) return Result.fail(new MalformedTermsVersion(name));
    return Result.ok(new TermsVersionName(name));
  }

  private constructor(value: string) {
    super(value);
  }
}

export class TermsText extends ValueObject<string> {
  static create(text: string): IResult<TermsText> {
    if (text.length < 1 || text.length > TEXT_LIMIT) return Result.fail(new TermsTextLength(text.length));
    return Result.ok(new TermsText(text));
  }

  private constructor(value: string) {
    super(value);
  }
}

export interface TermsVersionSnapshot {
  id: string;
  versionName: string;
  text: string;
  publishedBy: string;
  /** An ISO instant. */
  publishedAt: string;
  /** An ISO instant: when the version takes effect. A version stored before it was kept takes effect at its publication. */
  effectiveAt: string;
  version: number;
}

/**
 * One version of the terms, published once by an administrator and never changed (request 98). It takes effect at its `effectiveAt`,
 * announced in advance (terms, article 4.2): the version in force is the one that took effect last, and of two that take effect at the
 * same instant the one published last; that order of publication is kept with the row, not read from the clock. Its identity is
 * generated here.
 */
export class TermsVersion extends AggregateRoot {
  #versionName: TermsVersionName;
  #text: TermsText;
  #publishedBy: string;
  #publishedAt: Date;
  #effectiveAt: Date;

  private constructor(
    id: Id,
    versionName: TermsVersionName,
    text: TermsText,
    publishedBy: string,
    publishedAt: Date,
    effectiveAt: Date,
    version: number,
  ) {
    super(id, version);
    this.#versionName = versionName;
    this.#text = text;
    this.#publishedBy = publishedBy;
    this.#publishedAt = publishedAt;
    this.#effectiveAt = effectiveAt;
  }

  /**
   * Publishes a version at `at`, taking effect at `effectiveAt` (terms, article 4.2). While no version is in force (`inForce` null, the
   * very first publication), it takes effect at its publication, or at any later instant given. While one is, it is announced first: it
   * takes effect fifteen days after its publication, or at any later instant given (thirty days for an important change for the
   * professional hosts is the administrator's choice of date), and an earlier one is refused as TermsNoticeTooShort; the accounts are
   * then told, by the fact it records. The value objects refuse a malformed name or an empty or too long text.
   */
  static publish({
    versionName,
    text,
    by,
    at,
    effectiveAt,
    inForce,
  }: {
    versionName: string;
    text: string;
    by: string;
    at: Date;
    /** An ISO 8601 date or instant, or undefined for the earliest the notice allows. */
    effectiveAt: string | undefined;
    /** The name of the version in force at `at`, or null while none is. */
    inForce: string | null;
  }): IResult<TermsVersion> {
    const name = TermsVersionName.create(versionName);
    if (name.isFailure()) return name;
    const body = TermsText.create(text);
    if (body.isFailure()) return body;

    const earliest = inForce === null ? at : new Date(at.getTime() + TERMS_NOTICE_DAYS * DAY_MS);
    let effective = earliest;
    if (effectiveAt !== undefined) {
      const given = instantOf(effectiveAt);
      if (given.isFailure()) return given;
      if (given.data.getTime() < earliest.getTime()) {
        return Result.fail(new TermsNoticeTooShort(effectiveAt, earliest.toISOString()));
      }
      effective = given.data;
    }

    const terms = new TermsVersion(Id.generate(), name.data, body.data, by, at, effective, 0);
    terms.record(
      TermsPublishedEvent.set({
        version: name.data.value,
        by,
        at: at.toISOString(),
        effectiveAt: effective.toISOString(),
      }),
    );
    if (inForce !== null) {
      terms.record(
        TermsAnnouncedEvent.set({
          termsId: terms._id.value,
          version: name.data.value,
          effectiveAt: effective.toISOString(),
          replaces: inForce,
        }),
      );
    }
    return Result.ok(terms);
  }

  /** Rebuilds a version from storage. It records nothing: a stored version is not a new fact. */
  static fromSnapshot(snapshot: TermsVersionSnapshot): TermsVersion {
    const name = TermsVersionName.create(snapshot.versionName);
    if (name.isFailure()) throw new Error(`Terms ${snapshot.id} hold an invalid version`);
    const body = TermsText.create(snapshot.text);
    if (body.isFailure()) throw new Error(`Terms ${snapshot.id} hold an invalid text`);
    const effectiveAt = new Date(snapshot.effectiveAt);
    if (Number.isNaN(effectiveAt.getTime())) throw new Error(`Terms ${snapshot.id} hold an invalid effective date`);
    return new TermsVersion(
      new Id(snapshot.id),
      name.data,
      body.data,
      snapshot.publishedBy,
      new Date(snapshot.publishedAt),
      effectiveAt,
      snapshot.version,
    );
  }

  get versionName(): string {
    return this.#versionName.value;
  }

  /** When the version takes effect. */
  get effectiveAt(): Date {
    return new Date(this.#effectiveAt.getTime());
  }

  toSnapshot(): TermsVersionSnapshot {
    return {
      id: this._id.value,
      versionName: this.#versionName.value,
      text: this.#text.value,
      publishedBy: this.#publishedBy,
      publishedAt: this.#publishedAt.toISOString(),
      effectiveAt: this.#effectiveAt.toISOString(),
      version: this.version,
    };
  }
}

/** An administrator published a version of the terms (request 98). The policy announces it to the audit log. */
export class TermsPublishedEvent extends DomainEvent<{
  version: string;
  by: string;
  at: string;
  effectiveAt: string;
}> {}

/**
 * A version was published while another is in force, and takes effect at `effectiveAt` (terms, article 4.2): every open account is
 * told, by the policy. `replaces` is the version in force when it was published. The first version ever published is not announced.
 */
export class TermsAnnouncedEvent extends DomainEvent<{
  termsId: string;
  version: string;
  effectiveAt: string;
  replaces: string;
}> {}
