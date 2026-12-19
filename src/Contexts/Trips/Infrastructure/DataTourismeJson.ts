/** Reading DATAtourisme's JSON (ADR 189): a field may be one value or a list, a text a string or a text per language. */
export type Json = unknown;

/** The values of a field that may be one value or a list. */
export const all = (value: Json): Json[] =>
  Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];

/** A text in the language asked, from a plain string or a text per language (`fr`, `@fr`), the French or any other otherwise. */
export function textOf(value: Json, lang: string): string | null {
  for (const each of all(value)) {
    if (typeof each === 'string' && each.trim()) return each.trim();
    if (each && typeof each === 'object') {
      const texts = each as Record<string, Json>;
      for (const key of [lang, `@${lang}`, 'fr', '@fr', 'en', '@en', ...Object.keys(texts)]) {
        const text = textOf(texts[key], lang);
        if (text) return text;
      }
    }
  }
  return null;
}

export const field = (value: Json, key: string): Json =>
  all(value).flatMap(each => (each && typeof each === 'object' ? all((each as Record<string, Json>)[key]) : []));

export const dayOf = (value: Json): string | null => {
  const text = all(value).find((each): each is string => typeof each === 'string');
  return text && /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
};

export const hourOf = (value: Json): string | null => {
  const text = all(value).find((each): each is string => typeof each === 'string');
  const hour = text ? /(?:^|T)(\d{2}):(\d{2})/.exec(text) : null;
  return hour ? `${hour[1]}:${hour[2]}` : null;
};

export const numberOf = (value: Json): number | null => {
  const first = all(value)[0];
  const number = typeof first === 'string' ? Number(first) : first;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

/** A page or an image an event links to: an http or https address, and nothing else. */
export const linkOf = (value: Json): string | null => {
  for (const each of all(value)) {
    if (typeof each !== 'string') continue;
    try {
      const url = new URL(each.trim());
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      continue;
    }
  }
  return null;
};

/** The class name of a DATAtourisme type, with or without its namespace (`schema:Event`, `…/core#Concert`). */
export const className = (value: string) => value.replace(/^.*[#/:]/, '');

/** The point of a place, and the city it is in, from its `isLocatedAt`; null without a point. */
export function locatedAt(value: Json, lang: string): { city: string | null; lat: number; lng: number } | null {
  const geo = field(value, 'geo');
  const lat = numberOf(field(geo, 'latitude'));
  const lng = numberOf(field(geo, 'longitude'));
  if (lat === null || lng === null) return null;
  return { city: textOf(field(field(value, 'address'), 'addressLocality'), lang), lat, lng };
}

/** DATAtourisme's answer to a list: its objects, or null when it is not read as one. */
export async function objectsOf(
  fetcher: typeof fetch,
  url: string,
  apiKey: string,
  timeoutMs: number,
): Promise<{ objects: Json[] } | { failure: string }> {
  try {
    const response = await fetcher(url, {
      headers: { 'X-API-Key': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { failure: `DATAtourisme answered ${response.status}` };
    const answer = (await response.json()) as { objects?: Json };
    if (!answer || !Array.isArray(answer.objects)) return { failure: 'the answer is not read as a list' };
    return { objects: answer.objects };
  } catch (error) {
    return { failure: error instanceof Error ? error.message : 'no answer' };
  }
}
