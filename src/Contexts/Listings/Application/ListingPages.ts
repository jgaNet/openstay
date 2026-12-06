/**
 * The site's pages for what an assistant cannot do itself on a listing: its page on the host's screen (`edit`), where its photos are
 * uploaded from the host's device (`photos`), and the host's account (`account`, where the terms are accepted). `site` is the
 * site's origin, from the wiring; without a listing, the host's screen itself.
 */
export interface ListingPages {
  edit: string;
  photos: string;
  account: string;
}

export function listingPages(site: string, listingId: string | null): ListingPages {
  const anchor = listingId ? `#${encodeURIComponent(listingId)}` : '';
  return { edit: `${site}/host/${anchor}`, photos: `${site}/host/${anchor}`, account: `${site}/account/` };
}
