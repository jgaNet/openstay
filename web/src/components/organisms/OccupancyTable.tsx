import { Badge } from '@web/components/atoms/Badge';

/** A listing of the host's, as get_my_listings answers it: only what names it and where it stands is read. */
export interface HostListing {
  id: string;
  title: string;
  status: string;
}

/** A listing's occupancy over a range, as get_host_occupancy answers it. */
export interface Occupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  elsewhereNights?: number;
  occupancy: number;
}

interface Words {
  listing: string;
  nights: string;
  occupancy: string;
  noListing: string;
  noListings: string;
  noOccupancy: string;
  ofNights: (booked: number, available: number) => string;
  ofElsewhere: (n: number) => string;
  percent: (n: number) => string;
  listingStatus: Record<string, string>;
}

const Pending = () => <span class="skeleton" style="display: inline-block; width: 48px; height: 1em" />;

/**
 * A host's listings and their occupancy over a range, each read on its own: a skeleton while neither answered, the listings as soon as
 * one did, each row's figures once the occupancy is read (a skeleton while it is asked, a dash where it could not be), and a notice
 * for each read that failed. `listings` and `occupancy` are undefined while asked, false once they could not be read.
 */
export function OccupancyTable({
  listings,
  occupancy,
  titleOf,
  words: t,
}: {
  listings: Map<string, HostListing> | false | undefined | null;
  /** Null when there is no range to read it for. */
  occupancy: Map<string, Occupancy> | false | undefined | null;
  titleOf: (id: string) => string;
  words: Words;
}) {
  const known = occupancy === null ? false : occupancy;
  const counted = known instanceof Map ? known : null;
  if (listings === undefined && known === undefined) return <div class="skeleton" style="height: 80px" />;
  const ids = listings ? [...listings.keys()] : [];
  if (counted) for (const id of counted.keys()) if (!ids.includes(id)) ids.push(id);
  const notices = (
    <>
      {listings === false ? (
        <p class="notice warn" role="status">
          {t.noListings}
        </p>
      ) : null}
      {occupancy === false ? (
        <p class="notice warn" role="status">
          {t.noOccupancy}
        </p>
      ) : null}
    </>
  );
  if (!ids.length)
    return (
      <>
        {notices}
        {listings === false && known === false ? null : (
          <p class="muted" data-empty="listings">
            {t.noListing}
          </p>
        )}
      </>
    );
  return (
    <>
      {notices}
      <table>
        <thead>
          <tr>
            <th scope="col">{t.listing}</th>
            <th scope="col" class="num">
              {t.nights}
            </th>
            <th scope="col" class="num">
              {t.occupancy}
            </th>
          </tr>
        </thead>
        <tbody>
          {ids.map(id => {
            const entry = counted && counted.get(id);
            const listing = listings && listings.get(id);
            return (
              <tr key={id} data-listing={id}>
                <th scope="row">
                  <span class="name">{titleOf(id)}</span>
                  {listing ? (
                    <Badge status={listing.status}>{t.listingStatus[listing.status] || listing.status}</Badge>
                  ) : null}
                </th>
                {entry ? (
                  <td class="num">
                    {t.ofNights(entry.bookedNights + (entry.elsewhereNights || 0), entry.availableNights) +
                      (entry.elsewhereNights ? t.ofElsewhere(entry.elsewhereNights) : '')}
                  </td>
                ) : (
                  <td class="num">{known === undefined ? <Pending /> : '—'}</td>
                )}
                <td class="num">
                  {entry ? (
                    <div class="row" style="justify-content: flex-end">
                      <div class="bar" role="img" aria-label={t.percent(entry.occupancy)}>
                        <span style={`width: ${Math.max(0, Math.min(100, entry.occupancy))}%`} />
                      </div>
                      <span>{t.percent(entry.occupancy)}</span>
                    </div>
                  ) : known === undefined ? (
                    <Pending />
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
