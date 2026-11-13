import { CityTouristTaxRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';

/** The columns of a city's row that hold its tourist tax rule (feature 91): all null while no rule is set. */
export const TOURIST_TAX_COLUMNS =
  'tourist_tax_kind, tourist_tax_amount, tourist_tax_percent, tourist_tax_cap, children_under';

export interface TouristTaxRow {
  tourist_tax_kind: string | null;
  tourist_tax_amount: number | null;
  tourist_tax_percent: number | null;
  tourist_tax_cap: number | null;
  children_under: number | null;
}

/** The values of the tourist tax columns a rule is stored as, in the order of `TOURIST_TAX_COLUMNS`. */
export function touristTaxColumns(rule: CityTouristTaxRule | null): (string | number | null)[] {
  if (rule === null) return [null, null, null, null, null];
  if (rule.kind === 'per-guest-night') return ['per-guest-night', rule.amount, null, null, rule.childrenUnder];
  return ['percent', null, rule.percent, rule.capPerGuestNight, rule.childrenUnder];
}

/** The tourist tax rule a row holds, or `null` while none is set. */
export function touristTaxOfRow(row: TouristTaxRow): CityTouristTaxRule | null {
  if (row.tourist_tax_kind === null) return null;
  if (row.tourist_tax_kind === 'per-guest-night') {
    return { kind: 'per-guest-night', amount: row.tourist_tax_amount ?? 0, childrenUnder: row.children_under };
  }
  return {
    kind: 'percent',
    percent: row.tourist_tax_percent ?? 0,
    capPerGuestNight: row.tourist_tax_cap ?? 0,
    childrenUnder: row.children_under,
  };
}
