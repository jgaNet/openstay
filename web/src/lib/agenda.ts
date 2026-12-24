/** Days as the trips and the calendar write them (`YYYY-MM-DD`), and how the page's language says them. */
export const addDays = (iso: string, n: number): string => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** A day, as the reader's language writes it with these options. */
export const formatDay = (iso: string, locale: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(iso + 'T00:00:00').toLocaleDateString(locale, options);

/** A day in full words, without its year (« samedi 5 juillet »). */
export const longDay = (iso: string, locale: string): string =>
  formatDay(iso, locale, { weekday: 'long', day: 'numeric', month: 'long' });

/** A link that may be followed: http(s) only. */
export const httpLink = (url: unknown): string | null => (/^https?:\/\//i.test(String(url || '')) ? String(url) : null);

/** The kinds of a visit or an entry, in their order. */
export const KINDS = ['meal', 'walk', 'culture', 'nature', 'activity', 'shopping', 'transport', 'other'] as const;

export const isAgendaKind = (kind: unknown): kind is string => (KINDS as readonly unknown[]).includes(kind);
