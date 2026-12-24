import { ago } from '@web/components/atoms/RelativeTime';
import { fill, pageOf, S, words } from '@web/lib/akoste';

export type Notice = {
  id: string;
  kind: string;
  title: string;
  body: string;
  url: string;
  at?: string;
  unread?: boolean;
  listing?: { title: string; photo?: string };
  person?: { role: 'traveller' | 'host'; name: string };
};

/** What a notification is about (ADR 168): the listing's cover, or its initial when it has none. */
function Thumb({ listing }: { listing: NonNullable<Notice['listing']> }) {
  const photo = listing.photo && S().followable(listing.photo);
  return photo ? (
    <img class="notice-thumb" src={photo} alt="" loading="lazy" decoding="async" />
  ) : (
    <span class="notice-thumb is-empty" aria-hidden="true">
      {[...listing.title.trim()][0] || '·'}
    </span>
  );
}

/** One notification: its line, what it is about, its text and when, linked to the page it speaks of. */
export function NoticeItem({ notice: n }: { notice: Notice }) {
  const T = words();
  const about = [
    n.listing && <span class="notice-listing">{n.listing.title}</span>,
    n.person && <span class="notice-person">{fill(T.person[n.person.role], { name: n.person.name })}</span>,
  ].filter(Boolean);
  return (
    <li class={`notice-item${n.unread ? ' is-new' : ''}`} data-kind={n.kind}>
      <a href={pageOf(n.url)} data-nav-keep class={n.listing ? 'has-thumb' : undefined}>
        <span class="notice-dot" aria-hidden="true" />
        {n.listing && <Thumb listing={n.listing} />}
        <span class="notice-text">
          <span class="notice-title">
            <strong>{n.title}</strong>
            {n.unread && (
              <>
                {' '}
                <span class="pill new">{T.new}</span>
              </>
            )}
          </span>
          {about.length > 0 && (
            <span class="notice-about">
              {about.map((part, i) => (
                <>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  {part}
                </>
              ))}
            </span>
          )}
          <span class="notice-body">{n.body}</span>
          {n.at ? (
            <time dateTime={n.at} title={S().when(n.at, T.locale)}>
              {ago(n.at, T.locale)}
            </time>
          ) : (
            <span class="notice-time">{T.sending}</span>
          )}
        </span>
      </a>
    </li>
  );
}
