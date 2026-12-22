import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { JourneyPlaceInput, JourneyPlaceValue } from './DTOs';
import { InvalidJourneyPlace } from './JourneyExceptions';

const real = (value: unknown, bound: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= bound;

/** Where the person wants to stay: the label they say it by, 1 to 120 characters, and its coordinates, both or neither. */
export class JourneyPlace extends ValueObject<JourneyPlaceValue> {
  static readonly MAX_LABEL = 120;

  private constructor(value: JourneyPlaceValue) {
    super(value);
  }

  static create(input: JourneyPlaceInput): IResult<JourneyPlace> {
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    if (!label || label.length > JourneyPlace.MAX_LABEL) {
      return Result.fail(new InvalidJourneyPlace(`its label is 1 to ${JourneyPlace.MAX_LABEL} characters`));
    }
    const latitude = input.latitude ?? null;
    const longitude = input.longitude ?? null;
    if ((latitude === null) !== (longitude === null)) {
      return Result.fail(new InvalidJourneyPlace('a latitude goes with a longitude'));
    }
    if (latitude !== null && (!real(latitude, 90) || !real(longitude, 180))) {
      return Result.fail(new InvalidJourneyPlace('a latitude is within ±90, a longitude within ±180'));
    }
    return Result.ok(new JourneyPlace({ label, latitude, longitude }));
  }

  protected equalsValue(a: JourneyPlaceValue, b: JourneyPlaceValue): boolean {
    return a.label === b.label && a.latitude === b.latitude && a.longitude === b.longitude;
  }
}
