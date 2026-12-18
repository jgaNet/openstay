/**
 * The site's page an invitation opens (ADR 177): the secret is in the fragment, so that it reaches the page and never a server's log,
 * as an upload link's does (ADR 130). `site` is the site's origin, from the wiring.
 */
export function tripInvitationPage(site: string, invitation: string): string {
  return `${site}/trips/join/#${invitation}`;
}
