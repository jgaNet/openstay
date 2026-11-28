import { ICityTouristTaxes } from '@Contexts/Pricing/Domain/CityTouristTax/Ports/ICityTouristTaxes';

/**
 * A city's tourist tax rule as Pricing states it (feature 91, ADR 90), in its own words: `per-guest-night` charges `amount` cents per
 * guest and night; `percent` charges `percent` of each night's price per guest, at most `capPerGuestNight` cents per guest and night.
 * `childrenUnder` is the age below which children are exempt, `null` when nobody is.
 */
export type CityTouristTaxRule =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/** A city's tourist tax rule with the day it starts on, `YYYY-MM-DD`: the first night it taxes (feature 92, ADR 91). */
export type DatedCityTouristTaxRule = CityTouristTaxRule & { from: string };

/**
 * A stay as the tourist tax is worked out for it: its guests, how many of them are children, and each of its nights with its day and its price
 * in cents before any discount, in date order.
 */
export interface TaxedStay {
  guests: number;
  children: number;
  nights: { date: string; price: number }[];
}

/**
 * The tax of one night, in cents, under the rule in force on it (feature 91, ADR 90). The taxable guests are the guests less the children, when
 * the rule exempts children; otherwise all of them. `per-guest-night` is the taxable guests times the amount. `percent` is the night's price
 * divided by all the guests, times the percent, rounded down to the cent and at most the cap: that is the tax per guest, and times the taxable
 * guests it is the night's tax. The children count among all the guests in the price per guest.
 */
export function taxOfNight(
  rule: CityTouristTaxRule,
  stay: Pick<TaxedStay, 'guests' | 'children'>,
  price: number,
): number {
  const exempt = rule.childrenUnder === null ? 0 : stay.children;
  const taxable = stay.guests - exempt;

  if (rule.kind === 'per-guest-night') return taxable * rule.amount;

  const perGuest = Math.min(Math.floor((price * rule.percent) / (stay.guests * 100)), rule.capPerGuestNight);
  return perGuest * taxable;
}

/**
 * The rule in force on a day: the one with the latest start on or before it, or `null` when none starts that early (feature 92, ADR 91).
 */
export function ruleOn(rules: DatedCityTouristTaxRule[], day: string): DatedCityTouristTaxRule | null {
  let found: DatedCityTouristTaxRule | null = null;
  for (const rule of rules) {
    if (rule.from <= day && (found === null || rule.from > found.from)) found = rule;
  }
  return found;
}

/**
 * The tourist tax of a stay in cents, night by night (feature 92, ADR 91): each night is taxed by the rule in force on it, and a night that no
 * rule of the city covers is taxed as the host declared it: the guests times the host's amount, nobody exempt. With no rules at all, that is
 * the host's figure for every night, as it was before a city had a rule.
 */
export function taxOf(rules: DatedCityTouristTaxRule[], hostAmount: number, stay: TaxedStay): number {
  return stay.nights.reduce((tax, night) => {
    const rule = ruleOn(rules, night.date);
    return tax + (rule === null ? stay.guests * hostAmount : taxOfNight(rule, stay, night.price));
  }, 0);
}

/**
 * The tourist tax of a stay in a city, a domain service since it reads the city's rules through a port (feature 91, ADR 90; feature 92,
 * ADR 91). Pricing keeps no copy of the rules; the host's figure of the listing is given for the nights no rule covers.
 */
export class CityTouristTax {
  constructor(private readonly rules: ICityTouristTaxes) {}

  /** The tax of the stay in cents: each night by the rule in force on it, and the host's figure for the nights none covers. */
  async of(city: string, hostAmount: number, stay: TaxedStay): Promise<number> {
    return taxOf(await this.rules.rulesOf(city), hostAmount, stay);
  }
}
