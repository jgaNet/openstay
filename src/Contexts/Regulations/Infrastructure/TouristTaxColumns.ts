import { CityTouristTaxRule, DatedCityTouristTaxRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';

/** The columns of a tourist tax rule's row in `city_tourist_tax_rules`, after the city and the day it starts (feature 92, ADR 91). */
export const TOURIST_TAX_RULE_COLUMNS = 'from_date, kind, amount, percent, cap_per_guest_night, children_under';

export interface TouristTaxRuleRow {
  from_date: string;
  kind: string;
  amount: number | null;
  percent: number | null;
  cap_per_guest_night: number | null;
  children_under: number | null;
}

/** The values of a rule's columns after the city, in the order of `TOURIST_TAX_RULE_COLUMNS`: the kind, then its amounts, then the children. */
export function touristTaxRuleColumns(rule: DatedCityTouristTaxRule): (string | number | null)[] {
  if (rule.kind === 'per-guest-night')
    return [rule.from, 'per-guest-night', rule.amount, null, null, rule.childrenUnder];
  return [rule.from, 'percent', null, rule.percent, rule.capPerGuestNight, rule.childrenUnder];
}

/** A rule as its row holds it, with the day it starts on. */
export function datedTouristTaxRuleOfRow(row: TouristTaxRuleRow): DatedCityTouristTaxRule {
  return { ...touristTaxRuleOfRow(row), from: row.from_date };
}

/** The rule a row holds, without its day. */
export function touristTaxRuleOfRow(row: Omit<TouristTaxRuleRow, 'from_date'>): CityTouristTaxRule {
  if (row.kind === 'per-guest-night') {
    return { kind: 'per-guest-night', amount: row.amount ?? 0, childrenUnder: row.children_under };
  }
  return {
    kind: 'percent',
    percent: row.percent ?? 0,
    capPerGuestNight: row.cap_per_guest_night ?? 0,
    childrenUnder: row.children_under,
  };
}
