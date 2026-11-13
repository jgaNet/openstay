import { ICityTouristTaxes } from '@Contexts/Pricing/Domain/CityTouristTax/Ports/ICityTouristTaxes';

/**
 * A city's tourist tax rule as Pricing states it (feature 91, ADR 90), in its own words: `per-guest-night` charges `amount` cents per
 * guest and night; `percent` charges `percent` of each night's price per guest, at most `capPerGuestNight` cents per guest and night.
 * `childrenUnder` is the age below which children are exempt, `null` when nobody is.
 */
export type CityTouristTaxRule =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/** A stay as the tourist tax is worked out for it: its guests, how many of them are children, and the price of each of its nights. */
export interface TaxedStay {
  guests: number;
  children: number;
  /** The price of each night before any discount, in cents, in date order (the nights of the stay). */
  nightlyPrices: number[];
}

/**
 * The tourist tax of a stay under a city's rule, in cents (feature 91, ADR 90). The taxable guests are the guests less the children, when the
 * city exempts children; otherwise all of them. `per-guest-night` is the taxable guests times the nights times the amount. `percent` is, for
 * each night, its price divided by all the guests, times the percent, rounded down to the cent and at most the cap: that is the tax per guest
 * for the night, and times the taxable guests it is the night's tax. The children count among all the guests in the price per guest.
 */
export function taxOf(rule: CityTouristTaxRule, stay: TaxedStay): number {
  const exempt = rule.childrenUnder === null ? 0 : stay.children;
  const taxable = stay.guests - exempt;

  if (rule.kind === 'per-guest-night') return taxable * stay.nightlyPrices.length * rule.amount;

  return stay.nightlyPrices.reduce((tax, price) => {
    const perGuest = Math.min(Math.floor((price * rule.percent) / (stay.guests * 100)), rule.capPerGuestNight);
    return tax + perGuest * taxable;
  }, 0);
}

/**
 * The tourist tax of a stay in a city with a rule: a domain service, since it reads the rule through a port (feature 91, ADR 90). Pricing
 * keeps no copy of the rules; a city with no rule has no tax of this kind, and the host's own figure applies instead.
 */
export class CityTouristTax {
  constructor(private readonly rules: ICityTouristTaxes) {}

  /** The tax of the stay in cents, or `null` when the city has no rule (the host's figure applies). */
  async of(city: string, stay: TaxedStay): Promise<number | null> {
    const rule = await this.rules.ruleOf(city);
    return rule === null ? null : taxOf(rule, stay);
  }
}
