/**
 * The site's page an invitation opens (ADR 179): the secret is in the fragment, so that it reaches the page and never a server's log,
 * as an upload link's does (ADR 130). `site` is the site's origin, from the wiring.
 */
export function tripInvitationPage(site: string, invitation: string): string {
  return `${site}/trips/join/#${invitation}`;
}

/** The page where a trip's visit guides play (« Aujourd'hui », the trip named in its fragment). */
export function tripTodayPage(site: string, tripId: string): string {
  return `${site}/today/#${encodeURIComponent(tripId)}`;
}

/** The page where the guides of a person's agenda entries play (ADR 243): « Aujourd'hui », with no trip named. */
export function agendaTodayPage(site: string): string {
  return `${site}/today/`;
}
