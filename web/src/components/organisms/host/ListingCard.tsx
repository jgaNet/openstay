import { useState } from 'preact/hooks';

import { ListingPills } from '@web/components/molecules/ListingPills';
import { fill, S, words } from '@web/lib/akoste';
import type { Listing, Unit } from '@web/stores/host';

import { ArrivalTool } from './ArrivalTool';
import { BookingModeTool } from './BookingModeTool';
import { CalendarsTool } from './CalendarsTool';
import { EventVenueTool } from './EventVenueTool';
import { FreeHostingTool } from './FreeHostingTool';
import { ListingPhotos } from './ListingPhotos';
import { OutsideStaysTool } from './OutsideStaysTool';
import { PlaceTool } from './PlaceTool';
import { RestrictionsTool } from './RestrictionsTool';
import { SettingsTool } from './SettingsTool';
import { VerificationTool } from './VerificationTool';
import { VisibilityTool } from './VisibilityTool';
import { WidgetTool } from './WidgetTool';

/** The listing's cover in its summary: its first photo, or a house. */
function Cover({ listing: l }: { listing: Listing }) {
  const first = (l.photos || [])[0];
  return first ? <img src={first.url} alt="" loading="lazy" /> : <span aria-hidden="true">🏠</span>;
}

/**
 * One listing of the host (`#l-<id>`): its cover, its title, its place and its status, and a click opens its page
 * (`#<listing id>`), with everything the host sets on it. Which tools it has is decided as the page reads it: an archived listing
 * keeps its photos and its verification, a room of a hotel is placed by its establishment (ADR 109) and has no widget.
 */
export function ListingCard({
  listing: l,
  unit,
  open,
  auth,
}: {
  listing: Listing;
  unit: Unit | undefined;
  open: boolean;
  auth: string;
}) {
  const T = words();
  // What the listing was when the page read it: a tool shown or not stays so until the page is read again.
  const [shown] = useState(() => {
    const live = l.status !== 'archived';
    return {
      free: live,
      booking: live && l.free !== true,
      widget: !unit && l.status === 'published',
    };
  });
  const active = l.status === 'published' || l.status === 'archived';
  const id = encodeURIComponent(l.id);
  const tool = { listing: l, auth };
  return (
    <section
      class={['auth-card listing-card', active ? '' : 'inactive', open ? 'open' : '', open ? 'named' : '']
        .filter(Boolean)
        .join(' ')}
      id={'l-' + l.id}
    >
      <button
        type="button"
        class="listing-summary"
        aria-controls={`more-${l.id}`}
        aria-expanded={open ? 'true' : 'false'}
        onClick={() => {
          if (decodeURIComponent(location.hash.slice(1)) === l.id) return;
          location.hash = id;
        }}
      >
        <span class="summary-cover">
          <Cover listing={l} />
        </span>
        <span class="summary-text">
          <span class="summary-title" title={l.title}>
            {l.title}
          </span>
          <span class="summary-where muted">{l.city}</span>
          <span class="summary-pills">
            <ListingPills listing={l} />
          </span>
        </span>
      </button>
      <div class="listing-more" id={`more-${l.id}`} hidden={!open}>
        <p class="muted small">
          <a href={`../listing/${S().keep}#${id}`}>{T.seePage}</a> ·{' '}
          <a href={`../listing-history/${S().keep}#${id}`} data-history="">
            {T.history}
          </a>
        </p>
        <ListingPhotos {...tool} />
        <div class="place-tool">
          {unit ? (
            <p class="muted small">
              {fill(T.place.unit, { type: unit.type, hotel: unit.hotel })}{' '}
              <a href={`../hotels/${S().keep}`}>{T.place.toHotels}</a>
            </p>
          ) : (
            <PlaceTool {...tool} />
          )}
        </div>
        <div class="settings-tool">
          <SettingsTool {...tool} />
        </div>
        <div class="arrival-tool">
          <ArrivalTool {...tool} />
        </div>
        <div class="free-tool">{shown.free && <FreeHostingTool {...tool} />}</div>
        <div class="venue-tool">{shown.free && <EventVenueTool {...tool} />}</div>
        <div class="booking-mode-tool">{shown.booking && <BookingModeTool {...tool} />}</div>
        <div class="calendars-tool">{shown.free && <CalendarsTool {...tool} />}</div>
        <div class="restrictions-tool">{shown.free && <RestrictionsTool {...tool} />}</div>
        <div class="elsewhere-tool">{shown.free && <OutsideStaysTool {...tool} />}</div>
        <div class="visibility-tool">{shown.free && <VisibilityTool {...tool} />}</div>
        <div class="widget-tool">{shown.widget && <WidgetTool listing={l} />}</div>
        <VerificationTool {...tool} />
      </div>
    </section>
  );
}
