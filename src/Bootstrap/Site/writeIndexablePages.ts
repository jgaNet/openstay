/**
 * Writes the site's indexable pages (ADR 136) from the API's public reads, into the site's directory, before it is published:
 * `yarn site:pages` (the pages workflow runs it every hour and at every change of the site). It reads the indexes Booking and Hotels
 * answer, then each listing and establishment in French and in English, and writes their pages, the cities' pages, the index of
 * the cities and `sitemap-pages.xml`. The words it shows beside the hosts' are the site's own, read from its listing page.
 *
 * A read that fails stops the run with a failure: the site published before stays as it was, rather than one with pages missing.
 *
 *   AKOSTE_API=https://api.akoste.exostic.com/v1 yarn site:pages [site directory]
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  CityContents,
  EstablishmentRead,
  LANGUAGES,
  Language,
  ListingRead,
  Rating,
  Words,
  citiesPage,
  cityPage,
  establishmentPage,
  listingPage,
  money,
  paths,
  SiteChrome,
  dressed,
  siteChrome,
  sitemap,
  slugOf,
} from './indexablePages';

type ListingIndexEntry = { id: string; city: string; country: string; rating: Rating | null };
type EstablishmentIndexEntry = { id: string; city: string; country: string; roomTypeIds: string[] };

/** The directories the run writes, and only these: each run removes them first, so that a page whose thing left the search goes. */
const GENERATED = ['logements', 'villes', 'etablissements', 'en/homes', 'en/cities', 'en/establishments'];

async function read<T>(api: string, path: string, language?: Language): Promise<T> {
  const response = await fetch(`${api}${path}`, { headers: language ? { 'accept-language': language } : {} });
  if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
  return (await response.json()) as T;
}

/** The labels the site's listing page gives, in its language: the one place they are written (`window.AKOSTE_UI`). */
async function siteWords(site: string, language: Language, api: string): Promise<Words> {
  const html = await readFile(join(site, language === 'fr' ? 'listing' : 'en/listing', 'index.html'), 'utf8');
  const json = /window\.AKOSTE_UI = (\{.*\});\s*$/m.exec(html)?.[1];
  if (!json) throw new Error(`No AKOSTE_UI in the ${language} listing page`);
  const ui = JSON.parse(json) as { amenity: Record<string, string>; policy: Record<string, string> };
  const families = await read<{ settings: { name: string; label: string }[] }[]>(api, '/listing-settings', language);
  const setting = Object.fromEntries(families.flatMap(family => family.settings.map(each => [each.name, each.label])));
  return { amenity: ui.amenity, policy: ui.policy, setting };
}

/** Runs `work` over `items`, `width` at a time, in their order. */
async function inBatches<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const done: R[] = [];
  for (let start = 0; start < items.length; start += width) {
    done.push(...(await Promise.all(items.slice(start, start + width).map(work))));
  }
  return done;
}

/** The site's navigation, as its listing page carries it in each language (ADR 180): the one place it is written. */
async function siteChromes(site: string): Promise<Record<Language, SiteChrome>> {
  const of = async (from: string) => siteChrome(await readFile(join(site, from, 'index.html'), 'utf8'), from);
  return { fr: await of('/listing/'), en: await of('/en/listing/') };
}

async function write(
  site: string,
  path: string,
  content: string,
  chrome?: Record<Language, SiteChrome>,
): Promise<void> {
  const page = path.endsWith('/');
  const file = join(site, page ? `${path}index.html` : path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(
    file,
    page && chrome ? dressed(content, chrome[path.startsWith('/en/') ? 'en' : 'fr'], path) : content,
  );
}

export async function writeIndexablePages(api: string, site: string): Promise<{ pages: number }> {
  const words = Object.fromEntries(
    await Promise.all(LANGUAGES.map(async language => [language, await siteWords(site, language, api)])),
  ) as Record<Language, Words>;
  const chrome = await siteChromes(site);

  const listingIndex = await read<ListingIndexEntry[]>(api, '/listing-index');
  const establishmentIndex = await read<EstablishmentIndexEntry[]>(api, '/establishment-index');

  const listings = await inBatches(listingIndex, 8, async entry => ({
    entry,
    read: Object.fromEntries(
      await Promise.all(
        LANGUAGES.map(async language => [language, await read<ListingRead>(api, `/listings/${entry.id}`, language)]),
      ),
    ) as Record<Language, ListingRead>,
  }));
  const establishments = await inBatches(establishmentIndex, 8, async entry => ({
    entry,
    read: Object.fromEntries(
      await Promise.all(
        LANGUAGES.map(async language => {
          const read_ = await read<EstablishmentRead>(api, `/establishments/${entry.id}`, language);
          return [
            language,
            { ...read_, roomTypes: read_.roomTypes.filter(type => entry.roomTypeIds.includes(type.id)) },
          ];
        }),
      ),
    ) as Record<Language, EstablishmentRead>,
  }));

  for (const directory of GENERATED) await rm(join(site, directory), { recursive: true, force: true });

  const pairs: { fr: string; en: string }[] = [];
  for (const { entry, read: each } of listings) {
    for (const language of LANGUAGES) {
      await write(
        site,
        paths.listing(language, entry.id),
        listingPage(each[language], entry.rating, words[language], language),
        chrome,
      );
    }
    pairs.push({ fr: paths.listing('fr', entry.id), en: paths.listing('en', entry.id) });
  }
  for (const { entry, read: each } of establishments) {
    for (const language of LANGUAGES) {
      await write(site, paths.establishment(language, entry.id), establishmentPage(each[language], language), chrome);
    }
    pairs.push({ fr: paths.establishment('fr', entry.id), en: paths.establishment('en', entry.id) });
  }

  // A city is the listings and establishments whose city reads the same once slugged; it is named as its first one names it.
  const cities = new Map<string, Record<Language, CityContents>>();
  const cityOf = (city: string, country: string) => {
    const slug = slugOf(city);
    if (!cities.has(slug)) {
      const empty = (): CityContents => ({ city, country, listings: [], establishments: [] });
      cities.set(slug, { fr: empty(), en: empty() });
    }
    return cities.get(slug)!;
  };
  for (const { entry, read: each } of listings) {
    const city = cityOf(entry.city, entry.country);
    for (const language of LANGUAGES) {
      city[language].listings.push({
        id: entry.id,
        title: each[language].title,
        from: money(each[language].nightlyPrice, each[language].currency, language),
        rating: entry.rating,
      });
    }
  }
  for (const { entry, read: each } of establishments) {
    const city = cityOf(entry.city, entry.country);
    for (const language of LANGUAGES) city[language].establishments.push({ id: entry.id, name: each[language].name });
  }
  const sorted = [...cities.values()].sort((a, b) => a.fr.city.localeCompare(b.fr.city, 'fr'));
  for (const city of sorted) {
    for (const language of LANGUAGES)
      await write(site, paths.city(language, city[language].city), cityPage(city[language], language), chrome);
    pairs.push({ fr: paths.city('fr', city.fr.city), en: paths.city('en', city.fr.city) });
  }
  const counts = sorted.map(city => ({
    city: city.fr.city,
    count: city.fr.listings.length + city.fr.establishments.length,
  }));
  for (const language of LANGUAGES) await write(site, paths.cities(language), citiesPage(counts, language), chrome);
  pairs.push({ fr: paths.cities('fr'), en: paths.cities('en') });

  await write(site, '/sitemap-pages.xml', sitemap(pairs));
  return { pages: pairs.length * 2 };
}

if (process.argv[1] && /writeIndexablePages\.ts$/.test(process.argv[1])) {
  const api = (process.env.AKOSTE_API ?? 'https://api.akoste.exostic.com/v1').replace(/\/$/, '');
  const site = process.argv[2] ?? 'web/static';
  writeIndexablePages(api, site).then(
    ({ pages }) => process.stdout.write(`${pages} indexable pages written to ${site}\n`),
    error => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    },
  );
}
