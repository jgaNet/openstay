import { recordDecision } from '../audit/audit';
import { clockIso, clockNow } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { dateText, dayOf } from '../dates';
import { cityKey } from '../listings/listings';
import { inTransaction } from '../transactions';

/** The kinds of a city's tourist tax rule (request 91). */
export const TOURIST_TAX_KINDS = ['per-guest-night', 'percent'] as const;
export type TouristTaxKind = (typeof TOURIST_TAX_KINDS)[number];

/** The highest percentage of a night's price a `percent` rule may ask, a whole number from 1 to it. */
export const MAX_TOURIST_TAX_PERCENT = 10;
/** The ages a city may exempt children under: from 1 to 18 years old, the bounds included. */
export const MIN_CHILDREN_UNDER = 1;
export const MAX_CHILDREN_UNDER = 18;

/**
 * A city's tourist tax rule. `per-guest-night` charges `amount` (cents, in the listing's currency) per taxable guest and night.
 * `percent` charges `percent` of each night's price per guest, rounded down to the cent and at most `capPerGuestNight` per guest
 * and night. `childrenUnder` is the age below which children are exempt; `null` when nobody is.
 */
export type CityTouristTaxRule =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/** A rule as an administrator sends it, before it is checked: only the fields its kind takes may be given. `from` is the first night it taxes. */
export interface CityTouristTaxInput {
  kind: string;
  amount?: number;
  percent?: number;
  capPerGuestNight?: number;
  childrenUnder?: number | null;
  from?: string;
}

/** A rule of a city with the date it applies from (request 92): the first night it taxes, as `YYYY-MM-DD`. */
export interface DatedCityTouristTaxRule {
  from: string;
  rule: CityTouristTaxRule;
}

/**
 * The date a rule set now applies from (request 92): `from` as the administrator gives it, else `today`. Refused (422) when `from`
 * is not a real `YYYY-MM-DD` date, or is before `today`.
 */
export function checkRuleFrom(from: string | undefined, today: string): string {
  if (from === undefined) {
    return today;
  }
  if (dayOf(from) === undefined) {
    throw new Refusal(422, 'from is a date, YYYY-MM-DD');
  }
  if (from < today) {
    throw new Refusal(422, 'a rule applies from today or later');
  }
  return from;
}

/**
 * The rule that taxes the night `date` among a city's dated rules, in any order (request 92): the one with the latest `from` on or
 * before the night. `undefined` when the night is before every rule, which is taxed as the host declared it.
 */
export function ruleOn(rules: readonly DatedCityTouristTaxRule[], date: string): CityTouristTaxRule | undefined {
  let found: DatedCityTouristTaxRule | undefined;
  for (const dated of rules) {
    if (dated.from <= date && (found === undefined || dated.from > found.from)) {
      found = dated;
    }
  }
  return found?.rule;
}

/**
 * Checks a city's rule as an administrator sends it (request 91). Refused (422) when the kind is not one of `TOURIST_TAX_KINDS`,
 * when a field the kind does not take is given, when a value is out of its range, or when the children's age is out of its range.
 * Answers the rule as it is kept, with `childrenUnder` `null` when it is left out.
 */
export function checkCityTouristTaxRule(input: CityTouristTaxInput): CityTouristTaxRule {
  const childrenUnder = input.childrenUnder ?? null;
  if (
    childrenUnder !== null &&
    (!Number.isSafeInteger(childrenUnder) || childrenUnder < MIN_CHILDREN_UNDER || childrenUnder > MAX_CHILDREN_UNDER)
  ) {
    throw new Refusal(422, `childrenUnder is from ${MIN_CHILDREN_UNDER} to ${MAX_CHILDREN_UNDER}, or none`);
  }
  if (input.kind === 'per-guest-night') {
    if (input.percent !== undefined || input.capPerGuestNight !== undefined) {
      throw new Refusal(422, 'a per-guest-night rule takes an amount, not a percent or a cap');
    }
    if (!Number.isSafeInteger(input.amount) || input.amount! < 0) {
      throw new Refusal(422, 'the amount is 0 or more, in cents per guest and night');
    }
    return { kind: 'per-guest-night', amount: input.amount!, childrenUnder };
  }
  if (input.kind === 'percent') {
    if (input.amount !== undefined) {
      throw new Refusal(422, 'a percent rule takes a percent and a cap, not an amount');
    }
    if (!Number.isSafeInteger(input.percent) || input.percent! < 1 || input.percent! > MAX_TOURIST_TAX_PERCENT) {
      throw new Refusal(422, `the percent is a whole number from 1 to ${MAX_TOURIST_TAX_PERCENT}`);
    }
    if (!Number.isSafeInteger(input.capPerGuestNight) || input.capPerGuestNight! < 0) {
      throw new Refusal(422, 'the cap per guest and night is 0 or more, in cents');
    }
    return {
      kind: 'percent',
      percent: input.percent!,
      capPerGuestNight: input.capPerGuestNight!,
      childrenUnder,
    };
  }
  throw new Refusal(422, `the kind is one of ${TOURIST_TAX_KINDS.join(', ')}`);
}

/**
 * The tourist tax of a stay, in cents (request 91): the city's rule when it has one, else the listing's own figure per guest and
 * night. Children younger than the rule's `childrenUnder` are not taxed; the rule's percentage is of each night's price (`nightPrices`,
 * before any discount) divided by all the guests, children included, and rounded down to the cent. Without a rule `children` changes
 * nothing; a rule that exempts nobody taxes every guest.
 */
export function touristTaxOf(
  rule: CityTouristTaxRule | undefined,
  listingTax: number,
  guests: number,
  children: number,
  nightPrices: number[],
): number {
  if (rule === undefined) {
    return guests * nightPrices.length * listingTax;
  }
  const exempt = rule.childrenUnder === null ? 0 : children;
  const taxable = guests - exempt;
  if (rule.kind === 'per-guest-night') {
    return taxable * nightPrices.length * rule.amount;
  }
  return nightPrices.reduce((sum, price) => {
    const perGuest = Math.min(Math.floor((price * rule.percent) / (guests * 100)), rule.capPerGuestNight);
    return sum + perGuest * taxable;
  }, 0);
}

interface Row {
  from_date: string;
  kind: TouristTaxKind;
  amount: number | null;
  percent: number | null;
  cap_per_guest_night: number | null;
  children_under: number | null;
}

/** The tourist tax rules of the cities, kept in the database it was given. A city with no rule has none: its hosts' figures stand. */
export class CityTouristTaxes {
  constructor(private readonly database: Database) {}

  /** The dated rules of the city, read whatever the case of its name, in the order of `from`; none when no administrator set one. */
  async rulesOf(city: string): Promise<DatedCityTouristTaxRule[]> {
    const rows = await this.database
      .prepare(
        `SELECT from_date, kind, amount, percent, cap_per_guest_night, children_under
           FROM city_tourist_tax_rules WHERE city_key = ? ORDER BY from_date`,
      )
      .all<Row>(cityKey(city));
    return rows.map(row => ({ from: row.from_date, rule: ruleOfRow(row) }));
  }

  /** The rule the city has today (request 91, dated by request 92): the one `ruleOn` gives for today; `undefined` when there is none. */
  async ruleInForce(city: string): Promise<CityTouristTaxRule | undefined> {
    return ruleOn(await this.rulesOf(city), dateText(clockNow()));
  }

  /**
   * Sets a rule of a city from its `from` date (today when not given), whatever the case of its name: it replaces the rule the city
   * has from that date, and the others stay. Writes its entry of the audit log (request 67) in the same transaction. Refused (422)
   * when the rule is not checkable (see `checkCityTouristTaxRule`), the date is not one or is before today (see `checkRuleFrom`), or
   * the city is empty; then nothing is kept. Answers the dated rule as it is kept.
   */
  async set(adminId: string, city: string, input: CityTouristTaxInput): Promise<DatedCityTouristTaxRule> {
    const key = cityKey(city);
    if (key === '') {
      throw new Refusal(422, 'the city is needed');
    }
    const rule = checkCityTouristTaxRule(input);
    const from = checkRuleFrom(input.from, dateText(clockNow()));
    return inTransaction(this.database, async () => {
      await this.database
        .prepare(
          `INSERT INTO city_tourist_tax_rules (city_key, from_date, kind, amount, percent, cap_per_guest_night, children_under)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (city_key, from_date) DO UPDATE SET kind = EXCLUDED.kind, amount = EXCLUDED.amount,
             percent = EXCLUDED.percent, cap_per_guest_night = EXCLUDED.cap_per_guest_night,
             children_under = EXCLUDED.children_under`,
        )
        .run(
          key,
          from,
          rule.kind,
          rule.kind === 'per-guest-night' ? rule.amount : null,
          rule.kind === 'percent' ? rule.percent : null,
          rule.kind === 'percent' ? rule.capPerGuestNight : null,
          rule.childrenUnder,
        );
      await recordDecision(this.database, {
        at: clockIso(),
        adminId,
        action: 'city-tourist-tax-set',
        subjectId: key,
        note: null,
      });
      return { from, rule };
    });
  }
}

/** The rule a row of the table keeps. */
function ruleOfRow(row: Row): CityTouristTaxRule {
  const childrenUnder = row.children_under ?? null;
  if (row.kind === 'per-guest-night') {
    return { kind: 'per-guest-night', amount: row.amount as number, childrenUnder };
  }
  return {
    kind: 'percent',
    percent: row.percent as number,
    capPerGuestNight: row.cap_per_guest_night as number,
    childrenUnder,
  };
}
