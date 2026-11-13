import { AggregateRoot, DomainEvent, Id, IResult, Result, ValueObject } from '@Architecture/Domain';

import { MalformedTermsVersion, TermsTextLength } from './TermsExceptions';

/** A version name: 1 to 20 letters, digits, dots or dashes (request 98). Kept as given. */
const VERSION_NAME = /^[A-Za-z0-9.-]{1,20}$/;

/** The text of a version: 1 to 100,000 characters (request 98). */
const TEXT_LIMIT = 100_000;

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
  version: number;
}

/**
 * One version of the terms, published once by an administrator and never changed (request 98). The version published last is the
 * current one: that order is kept with the row, not read from the clock. Its identity is generated here.
 */
export class TermsVersion extends AggregateRoot {
  #versionName: TermsVersionName;
  #text: TermsText;
  #publishedBy: string;
  #publishedAt: Date;

  private constructor(
    id: Id,
    versionName: TermsVersionName,
    text: TermsText,
    publishedBy: string,
    publishedAt: Date,
    version: number,
  ) {
    super(id, version);
    this.#versionName = versionName;
    this.#text = text;
    this.#publishedBy = publishedBy;
    this.#publishedAt = publishedAt;
  }

  /** Publishes a version. The value objects refuse a malformed name or an empty or too long text; the record is the fact. */
  static publish({
    versionName,
    text,
    by,
    at,
  }: {
    versionName: string;
    text: string;
    by: string;
    at: Date;
  }): IResult<TermsVersion> {
    const name = TermsVersionName.create(versionName);
    if (name.isFailure()) return name;
    const body = TermsText.create(text);
    if (body.isFailure()) return body;

    const terms = new TermsVersion(Id.generate(), name.data, body.data, by, at, 0);
    terms.record(TermsPublishedEvent.set({ version: name.data.value, by, at: at.toISOString() }));
    return Result.ok(terms);
  }

  /** Rebuilds a version from storage. It records nothing: a stored version is not a new fact. */
  static fromSnapshot(snapshot: TermsVersionSnapshot): TermsVersion {
    const name = TermsVersionName.create(snapshot.versionName);
    if (name.isFailure()) throw new Error(`Terms ${snapshot.id} hold an invalid version`);
    const body = TermsText.create(snapshot.text);
    if (body.isFailure()) throw new Error(`Terms ${snapshot.id} hold an invalid text`);
    return new TermsVersion(
      new Id(snapshot.id),
      name.data,
      body.data,
      snapshot.publishedBy,
      new Date(snapshot.publishedAt),
      snapshot.version,
    );
  }

  get versionName(): string {
    return this.#versionName.value;
  }

  toSnapshot(): TermsVersionSnapshot {
    return {
      id: this._id.value,
      versionName: this.#versionName.value,
      text: this.#text.value,
      publishedBy: this.#publishedBy,
      publishedAt: this.#publishedAt.toISOString(),
      version: this.version,
    };
  }
}

/** An administrator published a version of the terms (request 98). The policy announces it to the audit log. */
export class TermsPublishedEvent extends DomainEvent<{ version: string; by: string; at: string }> {}
