import { Clock } from '@SharedKernel/Application/Clock';

import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { bookingKeyOf, standingOf } from '@Contexts/Journeys/Domain/Journey/JourneyGuidance';
import { JourneyBookingRead, JourneyStandingView, JourneyView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/**
 * A journey read as its owner reads it (ADR 195): its references asked of their owners at this reading, through the ports Journeys
 * owns — the listing chosen (Listings), the quote noted and the booking made with one of its keys (Booking) — and where it stands with
 * its next step derived from them, on Akoste's now. Nothing read here is stored.
 */
export class JourneyReading {
  constructor(
    private readonly listings: IJourneyListings,
    private readonly stays: IJourneyStays,
    private readonly clock: Clock,
  ) {}

  async read(journey: JourneyView, ownerId: string): Promise<JourneyStandingView> {
    const [listing, quote, booking] = await Promise.all([
      journey.listingId ? this.listings.findListing(journey.listingId) : null,
      journey.quote ? this.stays.findQuote(journey.quote.id, ownerId) : null,
      this.#booking(journey, ownerId),
    ]);
    return standingOf({ journey, listing, quote, booking, now: this.clock() });
  }

  /**
   * The booking made with a key the journey proposed, the latest revision's first: a booking made before the constraints changed is
   * still the person's, and is never proposed a second time. Failing that, the booking made from the quote noted with no key at all,
   * as Booking keeps it, at the revision the quote was noted at. Nothing else is looked for: no booking is guessed (ADR 195).
   */
  async #booking(journey: JourneyView, ownerId: string): Promise<JourneyBookingRead | null> {
    for (let revision = journey.revision; revision >= 1; revision--) {
      const booking = await this.stays.findBooking(ownerId, bookingKeyOf(journey.id, revision));
      if (booking) return { ...booking, revision };
    }
    if (!journey.quote) return null;
    const booking = await this.stays.findBookingOfQuote(ownerId, journey.quote.id);
    return booking ? { ...booking, revision: journey.quote.revision } : null;
  }
}
