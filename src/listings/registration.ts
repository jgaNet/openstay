import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal, RuleRefusal } from '../errors';
import { inTransaction } from '../transactions';

/** The name of the rule that refuses publishing a listing whose number its city's rule does not accept (request 79). */
export const REGISTRATION_RULE = 'REGISTRATION_NUMBER';

/** The longest registration number a listing may have, in characters (code points). */
export const REGISTRATION_NUMBER_MAX_LENGTH = 50;

/**
 * A city's rule on registration numbers: whether its listings must show one, and the pattern it must match. The pattern is a
 * regular expression the whole number must match, as if written `^(?:pattern)$`; it is `null` when the city requires none.
 */
export interface CityRegistrationRule {
  required: boolean;
  pattern: string | null;
}

/** The rule of a city no administrator has set: no number is required. */
export const NO_REGISTRATION_RULE: CityRegistrationRule = { required: false, pattern: null };

/** The whole-number form of a pattern. Compiled only after the pattern itself is known to compile on its own (see `checkCityRule`). */
function wholeNumber(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`);
}

/**
 * Checks a city's rule as an administrator sends it. A `required` rule needs a pattern. A pattern, when given, must be a regular
 * expression on its own and as the whole number, so that it cannot close its group early and match a part of the number only.
 * Refused (422) otherwise; nothing is kept then.
 */
export function checkCityRule(input: CityRegistrationRule): CityRegistrationRule {
  if (input.required && input.pattern === null) {
    throw new Refusal(422, 'a city that requires a registration number needs a pattern for it');
  }
  if (input.pattern !== null) {
    try {
      new RegExp(input.pattern);
      wholeNumber(input.pattern);
    } catch {
      throw new Refusal(422, 'the pattern is a regular expression');
    }
  }
  return { required: input.required, pattern: input.pattern };
}

/** Checks a registration number as a host gives it: 1 to 50 characters, and not only spaces. It is kept as given. */
export function checkRegistrationNumber(number: string): string {
  const length = [...number].length;
  if (length < 1 || length > REGISTRATION_NUMBER_MAX_LENGTH || number.trim() === '') {
    throw new Refusal(
      422,
      `the registration number is 1 to ${REGISTRATION_NUMBER_MAX_LENGTH} characters, and not only spaces`,
    );
  }
  return number;
}

/**
 * Refuses (422, naming the rule) the publishing of a listing whose city requires a number the listing does not show as its
 * pattern accepts. A city that requires none accepts any listing.
 */
export function checkPublishable(rule: CityRegistrationRule, number: string | null): void {
  if (!rule.required) {
    return;
  }
  const accepted = number !== null && rule.pattern !== null && wholeNumber(rule.pattern).test(number);
  if (!accepted) {
    throw new RuleRefusal(REGISTRATION_RULE);
  }
}

/** The rule of a city, by its key (see `cityKey`): none when no administrator set one. */
export async function cityRegistrationRule(database: Database, cityKey: string): Promise<CityRegistrationRule> {
  const row = (await database
    .prepare('SELECT required, pattern FROM city_registration_rules WHERE city_key = ?')
    .get(cityKey)) as unknown as { required: boolean; pattern: string | null } | undefined;
  return row === undefined ? NO_REGISTRATION_RULE : { required: row.required, pattern: row.pattern };
}

/** The city rules of the application, kept in the database it was given. */
export class CityRegistrations {
  constructor(private readonly database: Database) {}

  /** The rule of a city, by its key. */
  async rule(cityKey: string): Promise<CityRegistrationRule> {
    return cityRegistrationRule(this.database, cityKey);
  }

  /**
   * Sets the rule of a city, by its key, replacing the one it had; `required: false` lifts it. The rule and its entry of the audit log
   * (request 67) are written in one transaction, so a refused rule writes nothing. Answers the rule as it is kept.
   */
  async set(cityKey: string, adminId: string, input: CityRegistrationRule): Promise<CityRegistrationRule> {
    if (cityKey === '') {
      throw new Refusal(422, 'the city is needed');
    }
    const rule = checkCityRule(input);
    return inTransaction(this.database, async () => {
      await this.database
        .prepare(
          `INSERT INTO city_registration_rules (city_key, required, pattern) VALUES (?, ?, ?)
           ON CONFLICT (city_key) DO UPDATE SET required = EXCLUDED.required, pattern = EXCLUDED.pattern`,
        )
        .run(cityKey, rule.required, rule.pattern);
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'city-registration-set',
        subjectId: cityKey,
        note: null,
      });
      return rule;
    });
  }
}
