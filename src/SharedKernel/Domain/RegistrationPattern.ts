import { ValueObject } from '@Architecture/Domain/ValueObject';
import { IResult, Result } from '@Architecture/Domain/Result';
import { Exception } from '@Architecture/Domain/Exception';

/**
 * The format a city's registration number must have, as a regular expression the whole number must match, letters' case included:
 * it matches as if written `^(?:pattern)$`. It is a vocabulary every context agrees on, because Regulations keeps the pattern a city
 * sets and Listings checks a number against it when a listing is published (feature 79, ADR 81): one reading of the pattern, in one place.
 * Built through `create()`, which returns a Result: a text that is not a regular expression is a refusal, never a throw.
 */
export class RegistrationPattern extends ValueObject<string> {
  readonly #matcher: RegExp;

  private constructor(text: string, matcher: RegExp) {
    super(text);
    this.#matcher = matcher;
  }

  static create(raw: string): IResult<RegistrationPattern> {
    if (typeof raw !== 'string' || raw === '')
      return Result.fail(new InvalidRegistrationPattern({ pattern: String(raw) }));
    try {
      // The text must be a regular expression on its own first: wrapped, `a)|(b` would close its own group and compile as something else.
      new RegExp(raw);
      return Result.ok(new RegistrationPattern(raw, new RegExp(`^(?:${raw})$`)));
    } catch {
      return Result.fail(new InvalidRegistrationPattern({ pattern: raw }));
    }
  }

  /** The text the city set, as it was given. */
  get text(): string {
    return this.value;
  }

  /** Whether the whole number matches the pattern. */
  matches(number: string): boolean {
    return this.#matcher.test(number);
  }
}

/** A registration pattern that is not a regular expression, or is empty. */
export class InvalidRegistrationPattern extends Exception {
  constructor({ pattern }: { pattern: string }) {
    super({
      service: 'SharedKernel',
      type: 'InvalidRegistrationPattern',
      message: 'A registration pattern is a regular expression the whole number must match',
      context: { pattern },
    });
  }
}
