import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { RegistrationPattern } from '@SharedKernel/Domain/RegistrationPattern';

import { CityName } from './CityName';
import { CityNightCapSetEvent, CityRegistrationSetEvent, CityTouristTaxSetEvent } from './CityRulesEvents';
import {
  InvalidNightCap,
  InvalidTouristTaxFrom,
  RegistrationPatternRequired,
  TouristTaxFromInPast,
} from './CityRulesExceptions';
import { DatedCityTouristTaxRule } from './ReadModels';
import { isDay, parseTouristTaxRule, TouristTaxInput } from './TouristTaxRule';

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
  /** The city's tourist tax rules, each with the day it starts on, in the order of those days (feature 91, feature 92). */
  touristTaxes: DatedCityTouristTaxRule[];
  /** The most nights a listing in the city may be let in a calendar year, `null` when the city has no cap (feature 93, ADR 92). */
  nightCap: number | null;
}

/**
 * The rules of one city (feature 79, ADR 81; feature 91, ADR 90; feature 92, ADR 91): whether a listing there must show the number the town
 * hall gave it, and the format that number must match; and the tourist tax rules the city sets, each from the day it starts. There is one
 * per city, and an administrator sets each rule again whenever it changes: setting a rule replaces the rule of that same start day and keeps
 * the others. A registration rule that requires a number names its pattern; a pattern is a regular expression the whole number must match.
 * and the night cap, the most nights a listing in the city may be let in a calendar year, or none (feature 93, ADR 92). Anything else is refused
 * as a failed Result, and a rule that is set records its event.
 */
export class CityRules extends AggregateRoot {
  readonly #city: string;
  #required: boolean;
  #pattern: string | null;
  #touristTaxes: DatedCityTouristTaxRule[];
  #nightCap: number | null;

  private constructor(
    id: Id,
    version: number,
    city: string,
    required: boolean,
    pattern: string | null,
    touristTaxes: DatedCityTouristTaxRule[],
    nightCap: number | null,
  ) {
    super(id, version);
    this.#city = city;
    this.#required = required;
    this.#pattern = pattern;
    this.#touristTaxes = touristTaxes;
    this.#nightCap = nightCap;
  }

  /** Sets the registration rule of a city that has none yet, and records that it was set. */
  static create(input: { city: string } & CityRegistrationDecision): IResult<CityRules> {
    const city = CityName.create(input.city);
    if (city.isFailure()) return Result.fail(city.error);
    const rule = CityRules.#check(input.required, input.pattern);
    if (rule.isFailure()) return Result.fail(rule.error);

    const rules = new CityRules(Id.generate(), 0, city.data.value, input.required, input.pattern, [], null);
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

  /**
   * The rules of a city that has none yet: no registration number is required and no tourist tax rule is set. It records nothing; the first
   * rule set on it records the event. It is saved as the city's first row.
   */
  static startOf(city: string): CityRules {
    return new CityRules(Id.generate(), 0, city, false, null, [], null);
  }

  /** Rebuilds the rules from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: CityRulesSnapshot): CityRules {
    return new CityRules(
      new Id(snapshot.id),
      snapshot.version,
      snapshot.city,
      snapshot.required,
      snapshot.pattern,
      snapshot.touristTaxes.map(rule => ({ ...rule })),
      snapshot.nightCap,
    );
  }

  /** Replaces the registration rule of a city with the one an administrator set, and records that it was set. */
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

  /**
   * Sets a tourist tax rule of the city, from the day it starts: `from` when given, today otherwise (feature 92, ADR 91). The day must be a
   * real day and not before `today`; the values are checked by `parseTouristTaxRule` (ADR 90). A rule already set from that day is replaced,
   * the others stay. The rule set is recorded, and returned as it now stands. A refusal leaves the city's rules as they were.
   */
  setTouristTax(
    raw: TouristTaxInput,
    decision: { today: string; adminId: string; at: string },
  ): IResult<DatedCityTouristTaxRule> {
    const from = raw.from ?? decision.today;
    if (!isDay(from)) return Result.fail(new InvalidTouristTaxFrom());
    if (from < decision.today) return Result.fail(new TouristTaxFromInPast());

    const rule = parseTouristTaxRule(raw);
    if (rule.isFailure()) return Result.fail(rule.error);

    const dated: DatedCityTouristTaxRule = { ...rule.data, from };
    this.#touristTaxes = [...this.#touristTaxes.filter(each => each.from !== from), dated].sort((a, b) =>
      a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
    );
    this.record(
      CityTouristTaxSetEvent.set({
        city: this.#city,
        from,
        rule: rule.data,
        adminId: decision.adminId,
        at: decision.at,
      }),
    );
    return Result.ok({ ...dated });
  }

  /**
   * Sets the city's night cap (feature 93, ADR 92): the most nights a listing in the city may be let in a calendar year, a whole number from 1 to
   * 365, or `null` to lift it. Setting it again replaces it. The cap is read only by what comes after it: it refuses no booking already
   * confirmed. A refusal leaves the cap as it was; the setting is recorded and the cap as it now stands is returned.
   */
  setNightCap(nights: number | null, decision: { adminId: string; at: string }): IResult<number | null> {
    if (nights !== null && !(Number.isInteger(nights) && nights >= 1 && nights <= 365)) {
      return Result.fail(new InvalidNightCap());
    }
    this.#nightCap = nights;
    this.record(
      CityNightCapSetEvent.set({
        city: this.#city,
        nights,
        adminId: decision.adminId,
        at: decision.at,
      }),
    );
    return Result.ok(nights);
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

  /** The most nights a listing in the city may be let in a calendar year, `null` while the city has no cap. */
  get nightCap(): number | null {
    return this.#nightCap;
  }

  /** The city's tourist tax rules, copies, in the order of the day each starts on; `[]` while none is set. */
  get touristTaxes(): DatedCityTouristTaxRule[] {
    return this.#touristTaxes.map(rule => ({ ...rule }));
  }

  toSnapshot(): CityRulesSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      city: this.#city,
      required: this.#required,
      pattern: this.#pattern,
      touristTaxes: this.touristTaxes,
      nightCap: this.#nightCap,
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
