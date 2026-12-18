/**
 * A region a search may name, by its ISO 3166-2 code, and what it is made of: the country its listings are in and the prefixes their
 * postal codes start with. A French postal code starts with its département (two digits; three overseas; 20 for both of Corsica's),
 * so a region is the départements it groups, and a département (FR-29, FR-2A) is a region of its own. A listing whose address gave
 * no postal code is in no region.
 */
export interface SearchRegion {
  code: string;
  country: string;
  prefixes: string[];
}

/** The regions of France since 2016, each with its départements, and the five overseas regions. */
const FRANCE: Record<string, string[]> = {
  'FR-ARA': ['01', '03', '07', '15', '26', '38', '42', '43', '63', '69', '73', '74'],
  'FR-BFC': ['21', '25', '39', '58', '70', '71', '89', '90'],
  'FR-BRE': ['22', '29', '35', '56'],
  'FR-CVL': ['18', '28', '36', '37', '41', '45'],
  'FR-20R': ['20'],
  'FR-GES': ['08', '10', '51', '52', '54', '55', '57', '67', '68', '88'],
  'FR-HDF': ['02', '59', '60', '62', '80'],
  'FR-IDF': ['75', '77', '78', '91', '92', '93', '94', '95'],
  'FR-NOR': ['14', '27', '50', '61', '76'],
  'FR-NAQ': ['16', '17', '19', '23', '24', '33', '40', '47', '64', '79', '86', '87'],
  'FR-OCC': ['09', '11', '12', '30', '31', '32', '34', '46', '48', '65', '66', '81', '82'],
  'FR-PDL': ['44', '49', '53', '72', '85'],
  'FR-PAC': ['04', '05', '06', '13', '83', '84'],
  'FR-971': ['971'],
  'FR-972': ['972'],
  'FR-973': ['973'],
  'FR-974': ['974'],
  'FR-976': ['976'],
};

/**
 * The départements of metropolitan France, each by its own code (FR-29), its postal codes starting with its number. Corsica's two
 * share the prefix 20: Corse-du-Sud's postal codes start with 200 and 201, Haute-Corse's with 202 and 206. Paris is FR-75C since
 * 2019, and FR-75 is still heard; the overseas départements are the overseas regions above.
 */
const DEPARTEMENTS: Record<string, string[]> = {
  ...Object.fromEntries(
    Object.entries(FRANCE)
      .filter(([code]) => !['FR-20R', 'FR-971', 'FR-972', 'FR-973', 'FR-974', 'FR-976'].includes(code))
      .flatMap(([, numbers]) => numbers.map(number => [`FR-${number}`, [number]])),
  ),
  'FR-75C': ['75'],
  'FR-2A': ['200', '201'],
  'FR-2B': ['202', '206'],
};

const ALL: Record<string, string[]> = { ...FRANCE, ...DEPARTEMENTS };

/** The codes a search may name: the regions, then the départements. */
export const REGION_CODES: readonly string[] = Object.keys(ALL);

/** The region of a code, whatever its case, or `null` when the list has none. */
export function regionOf(code: string): SearchRegion | null {
  const key = code.trim().toUpperCase();
  const prefixes = ALL[key];
  return prefixes ? { code: key, country: 'FR', prefixes: [...prefixes] } : null;
}
