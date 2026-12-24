import { words } from '@web/lib/akoste';

// The languages a text may be written in, each named in itself; the page's own language comes first, chosen.
export const LANGUAGES: [string, string][] = [
  ['fr', 'Français'],
  ['en', 'English'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['pt', 'Português'],
  ['nl', 'Nederlands'],
];
export const languageName = (tag: string): string => (LANGUAGES.find(([t]) => t === tag) || [tag, tag])[1];

/** The languages to choose among, one chosen, one left out (a text's own, for its translations). */
export function LanguageOptions({
  selected = (document.documentElement.lang || 'fr').slice(0, 2),
  except = null,
}: {
  selected?: string;
  except?: string | null;
}) {
  return (
    <>
      {LANGUAGES.filter(([tag]) => tag !== except).map(([tag, name]) => (
        <option key={tag} value={tag} selected={tag === selected}>
          {name}
        </option>
      ))}
    </>
  );
}

// The countries a listing can be in, hence an establishment (its rooms are listings), named in the page's language.
const COUNTRIES = ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JP', 'LU', 'NL', 'PT', 'US'];

export function CountryOptions() {
  const T = words();
  let name = (c: string): string => c;
  try {
    const names = new Intl.DisplayNames([T.locale], { type: 'region' });
    name = c => names.of(c) || c;
  } catch {
    /* an old browser: the codes */
  }
  return (
    <>
      {COUNTRIES.map(c => [c, name(c)])
        .sort((a, b) => a[1].localeCompare(b[1], T.locale))
        .map(([c, n]) => (
          <option key={c} value={c} selected={c === 'FR'}>
            {n}
          </option>
        ))}
    </>
  );
}
