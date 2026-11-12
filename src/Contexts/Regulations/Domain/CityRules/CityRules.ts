import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { RegistrationPattern } from '@SharedKernel/Domain/RegistrationPattern';

import { CityName } from './CityName';
import { CityRegistrationSetEvent } from './CityRulesEvents';
import { RegistrationPatternRequired } from './CityRulesExceptions';

/** What an administrator decides about one city's registration number. */
export interface CityRegistrationDecision {
  required: boolean;
  pattern: string | null;
  adminId: string;
  at: string;
}

export interface CityRulesSnapshot {
  id: string;
  version: number;
  city: string;
  required: boolean;
  pattern: string | null;
}

/**
 * The registration rule of one city (feature 79, ADR 81): whether a listing there must show the number the town hall gave it, and the
 * format that number must match. There is one per city, and an administrator sets it again whenever it changes: setting it replaces the
 * rule. A rule that requires a number names its pattern; a pattern is a regular expression the whole number must match. Anything else is
 * refused as a failed Result, and a rule that is set records CityRegistrationSet.
 */
export class CityRules extends AggregateRoot {
  readonly #city: string;
  #required: boolean;
  #pattern: string | null;

  private constructor(id: Id, version: number, city: string, required: boolean, pattern: string | null) {
    super(id, version);
    this.#city = city;
    this.#required = required;
    this.#pattern = pattern;
  }

  /** Sets the rule of a city that has none yet, and records that it was set. */
  static create(input: { city: string } & CityRegistrationDecision): IResult<CityRules> {
    const city = CityName.create(input.city);
    if (city.isFailure()) return Result.fail(city.error);
    const rule = CityRules.#check(input.required, input.pattern);
    if (rule.isFailure()) return Result.fail(rule.error);

    const rules = new CityRules(Id.generate(), 0, city.data.value, input.required, input.pattern);
    rules.record(
      CityRegistrationSetEvent.set({
        city: rules.#city,
        required: input.required,
        pattern: input.pattern,
        adminId: input.adminId,
        at: input.at,
      }),
    );
    return Result.ok(rules);
  }

  /** Rebuilds a rule from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: CityRulesSnapshot): CityRules {
    return new CityRules(new Id(snapshot.id), snapshot.version, snapshot.city, snapshot.required, snapshot.pattern);
  }

  /** Replaces the rule of a city with the one an administrator set, and records that it was set. */
  replace(decision: CityRegistrationDecision): IResult<CityRules> {
    const rule = CityRules.#check(decision.required, decision.pattern);
    if (rule.isFailure()) return Result.fail(rule.error);

    this.#required = decision.required;
    this.#pattern = decision.pattern;
    this.record(
      CityRegistrationSetEvent.set({
        city: this.#city,
        required: decision.required,
        pattern: decision.pattern,
        adminId: decision.adminId,
        at: decision.at,
      }),
    );
    return Result.ok(this);
  }

  get city(): string {
    return this.#city;
  }

  get required(): boolean {
    return this.#required;
  }

  get pattern(): string | null {
    return this.#pattern;
  }

  toSnapshot(): CityRulesSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      city: this.#city,
      required: this.#required,
      pattern: this.#pattern,
    };
  }

  /** A rule that requires a number needs a pattern, and a pattern must be a regular expression. */
  static #check(required: boolean, pattern: string | null): IResult<null> {
    if (pattern === null) {
      if (required) return Result.fail(new RegistrationPatternRequired());
      return Result.ok(null);
    }
    const parsed = RegistrationPattern.create(pattern);
    if (parsed.isFailure()) return Result.fail(parsed.error);
    return Result.ok(null);
  }
}
