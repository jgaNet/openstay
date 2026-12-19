import { ITripPictures, PictureWanted, TripPicture } from '@Contexts/Trips/Application/Ports/ITripPictures';

/** How long the encyclopedia has to answer one stage's places, in milliseconds. */
export const PICTURES_TIMEOUT_MS = 4_000;
/** How far from a place its article may be, in metres. */
export const PICTURE_RADIUS_M = 1_500;
/** How many places are looked up at once. */
const AT_ONCE = 6;
/** How many places, found or not, are remembered. */
const REMEMBERED = 5_000;
/** The media servers the pictures are taken from (Commons' files and the thumbnails the API answers): no other address is answered. */
const MEDIA = /^https:\/\/(upload|thumb)\.wikimedia\.org\//;
/** Who asks, as the encyclopedia's rules want it said. */
const USER_AGENT = 'Akoste/1.0 (https://akoste.exostic.com; trip suggestions)';

const SMALL_WORDS = new Set(
  'le la les l de du des d un une et en au aux a à sur sous the of and at in on saint st ste sainte'.split(' '),
);

/** The words of a name that tell it apart, in lower case and without accents. */
export function wordsOf(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word.length > 1 && !SMALL_WORDS.has(word));
}

/**
 * Whether an article's title names the place: every word that tells the article apart is one of the place's, they share a word
 * of four letters at least (or the very same words), and the article says half of the place's words at least. « Col de
 * Peyresourde » names « COL DE PEYRESOURDE »; « Loudenvielle », the village, does not name « Lac de Génos-Loudenvielle ».
 */
export function names(article: string, place: string): boolean {
  const theirs = wordsOf(article.replace(/\s*\(.*\)\s*$/, ''));
  const ours = new Set(wordsOf(place));
  return (
    theirs.length > 0 &&
    theirs.every(word => ours.has(word)) &&
    (theirs.some(word => word.length >= 4) || theirs.length === ours.size) &&
    theirs.length * 2 >= ours.size
  );
}

/** A text of the encyclopedia's metadata, which is markup: its text alone, its entities read, at most 120 characters. */
export function plain(html: unknown): string | null {
  if (typeof html !== 'string') return null;
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, 120) : null;
}

type Page = { title?: string; thumbnail?: { source?: string }; pageimage?: string };
type Info = {
  title?: string;
  imageinfo?: { descriptionurl?: string; extmetadata?: Record<string, { value?: unknown }> }[];
};

/**
 * The pictures of Wikipedia's articles (ADR 190), at the address configured (`WIKIPEDIA_API_URL`, `{lang}` standing for the
 * language): for each place, the articles within 1.5 km of its point, the first whose title names it, and the image it shows, from
 * Wikimedia's media server only, with its author and its licence read from the image's own page. Asked with a timeout; whatever fails
 * answers no picture. What was found, or not, for a place is remembered.
 */
export class WikipediaTripPictures implements ITripPictures {
  readonly #known = new Map<string, TripPicture | null>();

  constructor(
    private readonly url: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly timeoutMs = PICTURES_TIMEOUT_MS,
  ) {}

  async picturesOf(places: PictureWanted[], lang: 'fr' | 'en'): Promise<Map<string, TripPicture>> {
    const found = new Map<string, TripPicture>();
    const signal = AbortSignal.timeout(this.timeoutMs);
    const asked = places.filter(place => !this.#known.has(`${lang}:${place.id}`));
    try {
      const images = new Map<string, string[]>(); // a file's name → the places it shows
      const thumbnails = new Map<string, string>();
      for (let i = 0; i < asked.length; i += AT_ONCE) {
        await Promise.all(
          asked.slice(i, i + AT_ONCE).map(async place => {
            const pages = await this.#pagesAround(place, lang, signal);
            const page = pages.find(each => each.title && names(each.title, place.title));
            const source = page?.thumbnail?.source;
            if (!page || !page.pageimage || typeof source !== 'string' || !MEDIA.test(source)) {
              this.#remember(`${lang}:${place.id}`, null);
              return;
            }
            images.set(page.pageimage, [...(images.get(page.pageimage) ?? []), place.id]);
            thumbnails.set(page.pageimage, source);
          }),
        );
      }
      if (images.size) {
        const credits = await this.#credits([...images.keys()], lang, signal);
        for (const [file, ids] of images) {
          const credit = credits.get(file);
          const picture: TripPicture | null = credit
            ? { url: thumbnails.get(file)!, page: credit.page, author: credit.author, licence: credit.licence }
            : null;
          for (const id of ids) this.#remember(`${lang}:${id}`, picture);
        }
      }
    } catch {
      // A source that fails or is slow answers what it found so far, and is asked again next time for the rest.
    }
    for (const place of places) {
      const picture = this.#known.get(`${lang}:${place.id}`);
      if (picture) found.set(place.id, picture);
    }
    return found;
  }

  #remember(key: string, picture: TripPicture | null) {
    if (this.#known.size >= REMEMBERED) this.#known.delete(this.#known.keys().next().value as string);
    this.#known.set(key, picture);
  }

  async #ask(lang: string, query: Record<string, string>, signal: AbortSignal): Promise<Record<string, unknown>> {
    const url = new URL(this.url.replace('{lang}', lang));
    for (const [key, value] of Object.entries({ action: 'query', format: 'json', formatversion: '2', ...query }))
      url.searchParams.set(key, value);
    const response = await this.fetcher(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw new Error(`The encyclopedia answered ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  async #pagesAround(place: PictureWanted, lang: string, signal: AbortSignal): Promise<Page[]> {
    const answer = await this.#ask(
      lang,
      {
        generator: 'geosearch',
        ggscoord: `${place.lat}|${place.lng}`,
        ggsradius: String(PICTURE_RADIUS_M),
        ggslimit: '10',
        prop: 'pageimages',
        piprop: 'thumbnail|name',
        pithumbsize: '800',
        pilimit: '10',
      },
      signal,
    );
    const pages = (answer.query as { pages?: Page[] } | undefined)?.pages;
    return Array.isArray(pages) ? pages : [];
  }

  async #credits(
    files: string[],
    lang: string,
    signal: AbortSignal,
  ): Promise<Map<string, { page: string; author: string | null; licence: string | null }>> {
    const credits = new Map<string, { page: string; author: string | null; licence: string | null }>();
    for (let i = 0; i < files.length; i += 50) {
      const batch = files.slice(i, i + 50);
      const answer = await this.#ask(
        lang,
        {
          titles: batch.map(file => `File:${file}`).join('|'),
          prop: 'imageinfo',
          iiprop: 'extmetadata|url',
          iiextmetadatafilter: 'Artist|LicenseShortName',
          iiextmetadatalanguage: lang,
        },
        signal,
      );
      const query = (answer.query ?? {}) as { pages?: Info[]; normalized?: { from?: string; to?: string }[] };
      // A file asked as « File:A_b.jpg » is answered under its own title (« Fichier:A b.jpg »): each is found back by its name.
      const nameOf = (title: string) => title.replace(/^[^:]+:/, '').replace(/_/g, ' ');
      for (const page of query.pages ?? []) {
        const info = page.imageinfo?.[0];
        const pageUrl = info?.descriptionurl;
        if (!page.title || typeof pageUrl !== 'string' || !/^https:\/\//.test(pageUrl)) continue;
        const file = batch.find(each => nameOf(each) === nameOf(page.title!));
        if (!file) continue;
        credits.set(file, {
          page: pageUrl,
          author: plain(info?.extmetadata?.Artist?.value),
          licence: plain(info?.extmetadata?.LicenseShortName?.value),
        });
      }
    }
    return credits;
  }
}
