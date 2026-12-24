import { S } from '@web/lib/akoste';

/** How long ago `iso` was, in the reader's words (« il y a 5 minutes »); past a week, its day. Its exact time in its title. */
export function ago(iso: string, locale: string, now: number = Date.now()): string {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return format.format(-minutes, 'minute');
  if (Math.abs(minutes) < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
  if (Math.abs(minutes) < 60 * 24 * 7) return format.format(-Math.round(minutes / 1440), 'day');
  return S().day(iso.slice(0, 10), locale);
}

export function RelativeTime({ iso, locale }: { iso: string; locale: string }) {
  return (
    <time dateTime={iso} title={S().when(iso, locale)}>
      {ago(iso, locale)}
    </time>
  );
}
