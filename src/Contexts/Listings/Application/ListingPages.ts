/**
 * The site's pages for what an assistant cannot do itself on a listing: its page on the host's screen (`edit`), where its photos are
 * uploaded from the host's device (`photos`), the host's account (`account`, where the terms are accepted), and the listing's page
 * as travellers will see it, which its host reads before it is published (`preview`). `site` is the site's origin, from the wiring;
 * without a listing, the host's screen itself.
 */
export interface ListingPages {
  edit: string;
  photos: string;
  account: string;
  preview: string;
}

export function listingPages(site: string, listingId: string | null): ListingPages {
  const anchor = listingId ? `#${encodeURIComponent(listingId)}` : '';
  return {
    edit: `${site}/host/${anchor}`,
    photos: `${site}/host/${anchor}`,
    account: `${site}/account/`,
    preview: listingId ? `${site}/listing/${anchor}` : `${site}/host/`,
  };
}

/**
 * The page an upload link opens (ADR 129): the secret is in the fragment, so that it reaches the page and never a server's log.
 */
export function photoUploadPage(site: string, secret: string): string {
  return `${site}/photos/#${secret}`;
}

/**
 * The administrators' page where a verification request's documents are read (ADR 117): the assistant that lists a request never
 * reads them, and sends the administrator there.
 */
export function verificationsPage(site: string, listingId: string): string {
  return `${site}/admin/verifications/#${encodeURIComponent(listingId)}`;
}
