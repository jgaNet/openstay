import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { JourneyConstraintsInput, JourneyConstraintsValue } from './DTOs';
import { JourneyBudget } from './JourneyBudget';
import { JourneyDates } from './JourneyDates';
import { JourneyParty } from './JourneyParty';
import { JourneyPlace } from './JourneyPlace';

type Parts = {
  place: JourneyPlace | null;
  dates: JourneyDates | null;
  party: JourneyParty | null;
  budget: JourneyBudget | null;
};

/** A part as a change leaves it: kept when the change does not name it, cleared when it sends `null`, made from what it sends. */
function part<T, I>(given: I | null | undefined, kept: T | null, make: (input: I) => IResult<T>): IResult<T | null> {
  if (given === undefined) return Result.ok(kept);
  if (given === null) return Result.ok(null);
  return make(given);
}

const sameAs = <T extends ValueObject<unknown>>(a: T | null, b: T | null): boolean =>
  a === null || b === null ? a === b : a.equals(b);

/**
 * What the person wants to book, as they said it (ADR 195): a place, the dates, the party, a budget — each missing until it is given,
 * each validated by its own value object. A change replaces the parts it names, clears those it sends as `null` and keeps the others.
 */
export class JourneyConstraints extends ValueObject<Parts> {
  private constructor(parts: Parts) {
    super(parts);
  }

  /** None given yet. */
  static none(): JourneyConstraints {
    return new JourneyConstraints({ place: null, dates: null, party: null, budget: null });
  }

  /** The constraints a request gives, each part validated; a part left out or `null` is not given. */
  static create(input: JourneyConstraintsInput): IResult<JourneyConstraints> {
    return JourneyConstraints.none().with(input);
  }

  /** Rebuilds the constraints stored; corrupted data is a programming error. */
  static fromValue(value: JourneyConstraintsValue): JourneyConstraints {
    const made = JourneyConstraints.create(value);
    if (made.isFailure()) throw new Error(`Corrupted journey constraints: ${made.error.message}`);
    return made.data;
  }

  /** These constraints with the parts a change names replaced, or cleared when sent as `null`; the others kept. */
  with(change: JourneyConstraintsInput): IResult<JourneyConstraints> {
    const place = part(change.place, this.value.place, JourneyPlace.create);
    if (place.isFailure()) return place;
    const dates = part(change.dates, this.value.dates, JourneyDates.create);
    if (dates.isFailure()) return dates;
    const party = part(change.party, this.value.party, JourneyParty.create);
    if (party.isFailure()) return party;
    const budget = part(change.budget, this.value.budget, JourneyBudget.create);
    if (budget.isFailure()) return budget;
    return Result.ok(
      new JourneyConstraints({ place: place.data, dates: dates.data, party: party.data, budget: budget.data }),
    );
  }

  /** The constraints as plain values, as they are stored and read. */
  toValue(): JourneyConstraintsValue {
    return {
      place: this.value.place ? { ...this.value.place.value } : null,
      dates: this.value.dates ? { ...this.value.dates.value } : null,
      party: this.value.party ? { ...this.value.party.value } : null,
      budget: this.value.budget ? { ...this.value.budget.value } : null,
    };
  }

  protected equalsValue(a: Parts, b: Parts): boolean {
    return (
      sameAs(a.place, b.place) && sameAs(a.dates, b.dates) && sameAs(a.party, b.party) && sameAs(a.budget, b.budget)
    );
  }
}
