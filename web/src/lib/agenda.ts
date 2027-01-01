import type { VisitGuideSummary } from '@web/lib/trip';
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

/** A day in a few letters, for a line that has little room: « lun. 5 juil. », or « 5 juil. » without its weekday. */
export const shortDay = (iso: string, locale: string, weekday = true): string =>
  formatDay(
    iso,
    locale,
    weekday ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' },
  );

/** A link that may be followed: http(s) only. */
export const httpLink = (url: unknown): string | null => (/^https?:\/\//i.test(String(url || '')) ? String(url) : null);

/** The kinds of a visit or an entry, in their order. */
export const KINDS = ['meal', 'walk', 'culture', 'nature', 'activity', 'shopping', 'transport', 'other'] as const;

export const isAgendaKind = (kind: unknown): kind is string => (KINDS as readonly unknown[]).includes(kind);

/** A thing of the calendar (GET /agenda, get_my_calendar): one's own entry, or a trip's stage or visit, read-only. */
export type AgendaItem = {
  id: string;
  origin: 'entry' | 'visit' | 'stage' | string;
  title: string;
  kind?: string;
  day: string;
  endDay?: string | null;
  time?: string | null;
  duration?: number | null;
  booked?: boolean;
  reservation?: string | null;
  overlaps?: string[];
  tripId?: string | null;
  tripName?: string | null;
  place?: { name?: string | null } | null;
  note?: string | null;
  url?: string | null;
  /** The days and hours it can be moved within, as its source gave them; none: any day. */
  window?: { day: string; opens: string | null; closes: string | null }[] | null;
  /** What the guide of one's own entry is, when it has one (ADR 243): read it all with GET /agenda/entries/{id}/guide. */
  guide?: VisitGuideSummary | null;
};
export type AgendaTrip = { id: string; name: string; from: string; to: string };
export type Agenda = { items: AgendaItem[]; trips: AgendaTrip[] };

/** The person's own today, as their device says it: never the server's day, never a day in UTC. */
export const today = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const weekday = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
export const monday = (iso: string): string => addDays(iso, -weekday(iso));
export const firstOfMonth = (iso: string): string => `${iso.slice(0, 7)}-01`;
export const lastOfMonth = (iso: string): string => {
  const d = new Date(firstOfMonth(iso) + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

/**
 * The days a mode shows from its anchor: the list from the anchor on, a day alone, a week from its Monday, a month by whole
 * weeks.
 */
export function rangeOf(mode: 'list' | 'day' | 'week' | 'month', anchor: string): { from: string; to: string | null } {
  if (mode === 'day') return { from: anchor, to: anchor };
  if (mode === 'week') return { from: monday(anchor), to: addDays(monday(anchor), 6) };
  if (mode === 'month') return { from: monday(firstOfMonth(anchor)), to: addDays(monday(lastOfMonth(anchor)), 6) };
  return { from: anchor, to: null };
}

/** The things of a day: those on it, and a stay that covers it (its last day, the day one leaves, excluded). */
export const itemsOn = (items: AgendaItem[], day: string): AgendaItem[] =>
  items.filter(i => (i.endDay ? i.day <= day && day < i.endDay : i.day === day));

/** When a thing of the calendar ends, after its start (« –22:30 »), from its time and duration; nothing without both. */
export const endOf = (item: { time?: string | null; duration?: number | null }): string => {
  if (!item.time || !item.duration) return '';
  const m = Number(item.time.slice(0, 2)) * 60 + Number(item.time.slice(3, 5)) + item.duration;
  return `–${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** The colour a thing of the calendar is drawn in: a stage's own, or its kind's. */
export const agendaKindOf = (item: AgendaItem): string =>
  item.origin === 'stage' ? 'stage' : isAgendaKind(item.kind) ? item.kind : 'other';
