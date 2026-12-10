/**
 * A traveller's card check at the provider (the free-hosting storm): `started` while the card waits to be verified on the provider's
 * page, `verified` once the provider said it is, never charged, and `ended` when its page expired unverified; a new check may then be
 * started.
 */
export type CardCheckStatus = 'started' | 'verified' | 'ended';

/** What Payments answers about a traveller's card check: its status and the page the card is verified on. */
export interface CardCheckView {
  status: CardCheckStatus;
  /** The provider's page the card is verified on; null once the check is verified or ended. */
  checkUrl: string | null;
  /** When the provider said the card is verified, ISO 8601; null until then. */
  verifiedAt: string | null;
}
