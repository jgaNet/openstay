import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidRegistrationNumber } from './ListingExceptions';

export interface RegistrationNumberDetails {
  number: string;
}

/**
 * The number the town hall gave a short-term let: 1 to 50 characters, not only spaces. It is kept as the host gave it, case and
 * spacing included, because a city's format is matched against exactly what the host wrote.
 */
export class RegistrationNumber extends ValueObject<RegistrationNumberDetails> {
  static readonly LENGTH_MAX = 50;

  static create(raw: unknown): IResult<RegistrationNumber> {
    if (typeof raw !== 'string') return Result.fail(new InvalidRegistrationNumber(raw));
    const length = [...raw].length;
    if (length < 1 || length > RegistrationNumber.LENGTH_MAX || raw.trim().length === 0) {
      return Result.fail(new InvalidRegistrationNumber(raw));
    }
    return Result.ok(new RegistrationNumber({ number: raw }));
  }

  protected equalsValue(a: RegistrationNumberDetails, b: RegistrationNumberDetails): boolean {
    return a.number === b.number;
  }
}
