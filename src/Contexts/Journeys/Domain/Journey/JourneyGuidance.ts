import {
  JourneyBookingRead,
  JourneyListing,
  JourneyQuestion,
  JourneyQuote,
  JourneyQuoteRead,
  JourneyStandingView,
  JourneyStep,
  JourneyView,
} from './ReadModels';

/**
 * The idempotency key a journey proposes to BookStay at a revision (ADR 195): the booking made with it is found again by its traveller
 * and this key, whatever happened to the conversation that asked for it. A new revision proposes a new key.
 */
export const bookingKeyOf = (journeyId: string, revision: number): string => `journey:${journeyId}:${revision}`;

/** What a reading of a journey knows: the journey as kept, and its references as their owners answered them at this reading. */
export interface JourneyFacts {
  journey: JourneyView;
  /** The listing chosen, as Listings says it now; null when none is chosen, or when it is no longer offered. */
  listing: JourneyListing | null;
  /** The quote noted, as Booking says it; null when none is noted. */
  quote: JourneyQuote | null;
  /** The booking found by a key the journey proposed, the latest revision's first; null when none was made with one. */
  booking: JourneyBookingRead | null;
  /** Akoste's now, from the one clock: what says whether the quote expired. */
  now: Date;
}

const ask = (questions: JourneyQuestion[], why: string): JourneyStep => ({
  kind: 'ask',
  operation: null,
  arguments: null,
  ask: questions,
  why,
});

const call = (operation: string, args: Record<string, unknown>, why: string): JourneyStep => ({
  kind: 'call',
  operation,
  arguments: args,
  ask: [],
  why,
});

/**
 * Where a journey stands and the one next step it allows, derived from what it keeps and what the owners say now (ADR 195): nothing of
 * it is stored. In order: a journey abandoned allows none; a booking found by its key is followed where Booking has it; a constraint
 * missing is asked; with no listing chosen (or one no longer offered) the next step is a search; with no quote noted at the current
 * revision, or one expired, a quote; with a current quote and no booking, the person's approval of BookStay on it, under the journey's
 * key. The journey never runs the step: the assistant calls the operation, under its own rules and approval.
 */
export function standingOf({ journey, listing, quote, booking, now }: JourneyFacts): JourneyStandingView {
  const { listingId, quote: note, ...kept } = journey;
  const bookingKey = bookingKeyOf(journey.id, journey.revision);
  const listingRead =
    listingId === null
      ? null
      : listing
        ? { ...listing, available: true }
        : { id: listingId, available: false, title: null, city: null, capacity: null, instantBooking: null };
  const quoteRead: JourneyQuoteRead | null =
    note && quote
      ? {
          ...quote,
          notedAtRevision: note.revision,
          current: note.revision === journey.revision,
          expired: Date.parse(quote.validUntil) <= now.getTime(),
        }
      : null;
  const standing = (phase: JourneyStandingView['phase'], step: JourneyStep | null): JourneyStandingView => ({
    ...kept,
    phase,
    listing: listingRead,
    quote: quoteRead,
    bookingKey,
    booking,
    nextSteps: step ? [step] : [],
  });

  if (journey.status === 'abandoned') return standing('abandoned', null);
  if (booking) return standing('booked', bookingStep(booking, journey.revision));

  const { place, dates, party, budget } = journey.constraints;
  const missing: JourneyQuestion[] = [
    ...(place === null && listingId === null ? (['place'] as const) : []),
    ...(dates === null ? (['dates'] as const) : []),
    ...(party === null ? (['party'] as const) : []),
    ...(budget !== null && budget.basis === null ? (['budgetBasis'] as const) : []),
  ];
  if (missing.length || !dates || !party)
    return standing(
      'gathering',
      ask(
        missing,
        `Ask the person for ${missing.join(', ')}, then change the journey's constraints (ChangeJourneyConstraints).`,
      ),
    );

  const guests = party.adults + party.children;
  if (!listingRead || !listingRead.available) {
    const args: Record<string, unknown> = {
      ...(place ? { city: place.label } : {}),
      checkIn: dates.checkIn,
      checkOut: dates.checkOut,
      guests: String(guests),
      ...(budget && budget.basis === 'night' ? { maxPrice: String(budget.amount), currency: budget.currency } : {}),
    };
    return standing(
      'choosing',
      call(
        'SearchListings',
        args,
        listingRead
          ? `The listing chosen (${listingRead.id}) is no longer offered: search again, then choose one (ChooseJourneyListing).`
          : 'No listing is chosen: search with the constraints, then choose one with the person (ChooseJourneyListing).',
      ),
    );
  }

  if (!quoteRead || !quoteRead.current || quoteRead.expired) {
    const why = !quoteRead
      ? 'No quote is noted: ask Booking for one, then note it (NoteJourneyQuote).'
      : !quoteRead.current
        ? `The quote noted was given at revision ${quoteRead.notedAtRevision}, before the constraints changed: ask for a new one, then note it (NoteJourneyQuote).`
        : 'The quote noted has expired: ask for a new one, then note it (NoteJourneyQuote).';
    return standing(
      'quoting',
      call(
        'QuoteStay',
        {
          listingId: listingRead.id,
          checkIn: dates.checkIn,
          checkOut: dates.checkOut,
          guests,
          children: party.children,
        },
        why,
      ),
    );
  }

  return standing(
    'approving',
    call(
      'RequestApproval',
      {
        operation: 'BookStay',
        intentionId: quoteRead.id,
        digest: quoteRead.digest,
        expiresAt: quoteRead.validUntil,
        arguments: { idempotencyKey: bookingKey },
      },
      'The quote is current: ask the person to approve the booking, with the journey’s key, so that the booking is found again by it.',
    ),
  );
}

/** The step a booking found calls for, where Booking has it; one made at an earlier revision is the person's to decide on. */
function bookingStep(booking: JourneyBookingRead, revision: number): JourneyStep {
  if (booking.revision !== revision)
    return ask(
      [],
      `The booking ${booking.id} (${booking.status}) was made at revision ${booking.revision}, before the constraints changed, and stays as it is: ask the person whether to keep it, change its dates (ChangeBookingDates) or cancel it (CancelBooking), each on their approval.`,
    );
  switch (booking.status) {
    case 'confirmed':
      return call(
        'GetBookingPayment',
        { bookingId: booking.id },
        'The booking is confirmed: read its payment, and pay it before its deadline if something is due.',
      );
    case 'requested':
      return call(
        'GetBooking',
        { bookingId: booking.id },
        'The booking waits for its host’s answer: read where it stands.',
      );
    default:
      return ask(
        [],
        `The booking ${booking.id} is ${booking.status}: another booking under this journey needs a change of its constraints (a new revision, a new key); ask the person what they want.`,
      );
  }
}
