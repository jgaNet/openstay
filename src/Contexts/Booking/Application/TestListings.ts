import { Exception, NotFoundException } from '@Architecture/Domain';

import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { NotATestListing } from '@Contexts/Booking/Domain/Booking/BookingExceptions';

/**
 * What the test mark refuses of a caller on a listing (ADR 212): a test host's listing does not exist for anyone but a test account,
 * so it is not found; a test account books test listings only, so a real host's listing is refused as NotATestListing. Neither, or
 * both, refuses nothing. A caller who is not signed in is no test account.
 */
export async function testMarkRefusal(
  testers: ITesters,
  hostId: string,
  callerId: string | undefined,
): Promise<Exception | null> {
  const marked = await testers.testersAmong(callerId ? [hostId, callerId] : [hostId]);
  const testHost = marked.has(hostId);
  const tester = callerId !== undefined && marked.has(callerId);
  if (testHost && !tester) return new NotFoundException('Booking', 'Listing not found');
  if (!testHost && tester) return new NotATestListing();
  return null;
}
