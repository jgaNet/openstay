import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { PassThroughCountry } from './PassThroughCountry';
import { PassThroughCountriesSetEvent } from './PassThroughCountriesEvents';
import { InvalidPassThroughCountry } from './PassThroughCountriesExceptions';

/** What an administrator decides: the countries where a card fee may be passed on, and when. */
export interface PassThroughDecision {
  countries: unknown;
  adminId: string;
  at: string;
}

export interface PassThroughCountriesSnapshot {
  id: string;
  version: number;
  countries: string[];
}

/**
 * The countries where the law lets a merchant pass the provider's card fee on to the traveller (feature 90, ADR 89), as an administrator
 * says it. There is one list, empty until it is set; setting it replaces it. Every country is one of the codes Port Ouvert lists, and
 * anything else is refused as a failed Result; a country named twice is one. The list is kept in alphabetical order. Setting it
 * records PassThroughCountriesSet.
 */
export class PassThroughCountries extends AggregateRoot {
  #countries: string[];

  private constructor(id: Id, version: number, countries: string[]) {
    super(id, version);
    this.#countries = countries;
  }

  /** Sets the list when none was ever set, and records that it was. */
  static establish(decision: PassThroughDecision): IResult<PassThroughCountries> {
    const countries = PassThroughCountries.#check(decision.countries);
    if (countries.isFailure()) return Result.fail(countries.error);

    const list = new PassThroughCountries(Id.generate(), 0, countries.data);
    list.record(
      PassThroughCountriesSetEvent.set({ countries: countries.data, adminId: decision.adminId, at: decision.at }),
    );
    return Result.ok(list);
  }

  /** Rebuilds the list from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: PassThroughCountriesSnapshot): PassThroughCountries {
    return new PassThroughCountries(new Id(snapshot.id), snapshot.version, [...snapshot.countries]);
  }

  /** Revises the list with the one an administrator set, and records that it was set. */
  revise(decision: PassThroughDecision): IResult<PassThroughCountries> {
    const countries = PassThroughCountries.#check(decision.countries);
    if (countries.isFailure()) return Result.fail(countries.error);

    this.#countries = countries.data;
    this.record(
      PassThroughCountriesSetEvent.set({ countries: countries.data, adminId: decision.adminId, at: decision.at }),
    );
    return Result.ok(this);
  }

  get countries(): string[] {
    return [...this.#countries];
  }

  toSnapshot(): PassThroughCountriesSnapshot {
    return { id: this._id.value, version: this.version, countries: [...this.#countries] };
  }

  /** A list of listed codes, each once, in alphabetical order. */
  static #check(raw: unknown): IResult<string[]> {
    if (!Array.isArray(raw)) return Result.fail(new InvalidPassThroughCountry(raw));
    const codes = new Set<string>();
    for (const each of raw) {
      const country = PassThroughCountry.create(each);
      if (country.isFailure()) return Result.fail(country.error);
      codes.add(country.data.value);
    }
    return Result.ok([...codes].sort());
  }
}
