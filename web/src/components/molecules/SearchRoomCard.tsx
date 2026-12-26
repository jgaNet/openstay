import { CoverArt } from '@web/components/atoms/CoverArt';
import { fill, money, nightsOf, plural, roomHref, roomsFor, shownCity, T } from '@web/lib/searchQuery';

/** A hotel's room type of the results (the site's former search.js's roomCard): the rooms the party needs, their total, the rooms free. */
export function SearchRoomCard({ type: t, query: q }: { type: any; query: any }) {
  const W = T();
  const n = roomsFor(t, q);
  const nights = nightsOf(q);
  return (
    <li>
      <a class="card room-card" href={roomHref(t, q)}>
        <div class="cover">
          <CoverArt url={t.coverPhotoUrl} scene="city" />
          <span class="badge">{W.hotelW}</span>
        </div>
        <div class="row">
          <h3>{t.name}</h3>
        </div>
        <div class="sub">{`${t.establishmentName} · ${shownCity(t.city)}`}</div>
        <div class="price tabular">
          <b>{money(t.nightlyPrice, t.currency)}</b> <span class="muted">{W.aRoom}</span>
          {nights ? (
            <span class="total">
              {fill(W.roomsTotal, {
                rooms: plural(n, W.rooms),
                total: money(t.nightlyPrice * n * nights, t.currency),
                nights: plural(nights, W.nights),
              })}
            </span>
          ) : null}
        </div>
        <div class="sub">{plural(t.freeUnits, W.freeRooms)}</div>
      </a>
    </li>
  );
}
