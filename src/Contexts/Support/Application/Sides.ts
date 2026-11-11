import { OpenedBy } from '@Contexts/Support/Domain/Claim/DTOs';

/**
 * The side of a stay an account is on, for a claim: the traveller, or the host side (the host, or the owner or a manager of the
 * organisation the listing is in). A viewer, or an account on both sides, is on neither and may neither open nor answer (ADR 74).
 */
export function sideOf(isTraveller: boolean, isHostSide: boolean): OpenedBy | null {
  if (isTraveller === isHostSide) return null;
  return isTraveller ? 'traveller' : 'host';
}
