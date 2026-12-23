/**
 * What an assistant may propose next, read from an answer it was just given: the steps a person usually takes from there, each with
 * the tool that takes it. They are said beside the answer, as a second text the model reads, and never in the answer's data, which
 * the views and the REST API share: a step is a proposal for the person to accept, never something the assistant does unasked.
 *
 * The steps are read from the answer alone. Nothing here reads the clock (Akoste's now is the server's, and a step that depends on
 * the date is left to the tool, which refuses it by name when it is not due), and nothing here decides a rule: the tool that runs the
 * step decides, as it always does.
 */

type Row = Record<string, unknown>;

const MAX_STEPS = 4;

/** The rows of a list answer, `{ items: [...] }`, a search's `{ listings: [...] }` or a bare array; none for any other answer. */
const rowsOf = (data: unknown): Row[] => {
  const list = data as { items?: unknown; listings?: unknown } | null;
  const items = Array.isArray(data) ? data : (list?.items ?? list?.listings);
  return Array.isArray(items) ? items.filter((row): row is Row => typeof row === 'object' && row !== null) : [];
};

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/** How a booking is named in a step: its listing's title when the answer carries it, and its id, which the tools take. */
const named = (booking: Row): string => {
  const listing = booking.listing as Row | undefined;
  const title = text(listing?.title) ?? text(booking.title);
  const id = text(booking.id) ?? text(booking.bookingId) ?? '';
  return title ? `the booking ${id} at “${title}”` : `the booking ${id}`;
};

const unpaid = (booking: Row): boolean => {
  const payment = booking.payment as Row | null | undefined;
  if (payment && typeof payment === 'object') return payment.status !== 'paid' && payment.status !== 'declared';
  if ('paidAt' in booking) return booking.paidAt === null && Number(booking.total ?? 1) > 0;
  return false;
};

/** The steps one booking calls for, as the reader's side sees it (`traveller`, `host`, or unknown). */
/** When a stay's reviews are written: from its check-out day, up to 14 days after it (ADR 186). */
function reviewWindow(booking: Row): string {
  const checkOut = typeof booking.checkOut === 'string' ? booking.checkOut : null;
  return checkOut
    ? `from its check-out day (${checkOut}) up to 14 days after it`
    : 'from its check-out day up to 14 days after it';
}

function bookingSteps(booking: Row, reader: 'traveller' | 'host' | undefined): string[] {
  const name = named(booking);
  const id = text(booking.id) ?? text(booking.bookingId);
  if (!id) return [];
  switch (booking.status) {
    case 'confirmed':
      if (unpaid(booking) && reader !== 'host')
        return [
          `${name} is confirmed but not paid: read get_booking_payment, then ask the approval to pay it (request_approval, operation "PayBooking") before its deadline, or it lapses.`,
        ];
      if (unpaid(booking))
        return [
          `${name} awaits its traveller's payment: nothing is for the host to do; send_message can remind the traveller, and the booking lapses unpaid past its deadline.`,
        ];
      if (booking.stay === 'ongoing')
        return reader === 'host'
          ? [`${name} is under way: get_conversation or send_message to stay in touch with the traveller.`]
          : [
              `${name} is under way: get_arrival_instructions to get in; once in, confirm the arrival on their approval (confirm_arrival), or open_claim if something is wrong.`,
            ];
      if (booking.stay === 'past')
        return reader === 'host'
          ? [
              `${name} is over: review_guest to review the traveller ${reviewWindow(booking)}, and ask the host for one word on the stay's stamp in the traveller's passport (the appreciation, from its list).`,
            ]
          : [`${name} is over: review_stay to review it ${reviewWindow(booking)}.`];
      return reader === 'host'
        ? [
            `${name} is to come and paid: set_arrival_instructions if the arrival instructions are not written yet, and set_local_tips to share the host's local tips.`,
          ]
        : [
            `${name} is to come and paid: get_arrival_instructions before the arrival, send_message to the host for any question.`,
          ];
    case 'requested':
      return reader === 'host'
        ? [
            `${name} is a request waiting for the host: get_traveller_passport to read the traveller, then accept_booking_request or decline_booking_request (on the host's approval) before it expires.`,
          ]
        : [
            `${name} waits for the host's answer: send_message to the host, or search other places meanwhile; cancel_booking withdraws it (on the traveller's approval).`,
          ];
    case 'lapsed':
    case 'declined':
    case 'expired':
    case 'withdrawn':
      return reader === 'host'
        ? []
        : [`${name} did not become a stay: show_search_results to find other places for the same dates.`];
    default:
      return [];
  }
}

const unique = (steps: string[]): string[] => [...new Set(steps)].slice(0, MAX_STEPS);

/** The steps an answer of `tool` calls for, in the order to propose them; none when it calls for nothing in particular. */
export function nextStepsOf(tool: string, data: unknown): string[] {
  const answer = (data ?? {}) as Row;
  switch (tool) {
    case 'get_my_bookings':
    case 'show_traveller_dashboard': {
      const bookings = rowsOf(data);
      if (!bookings.length)
        return [
          'No booking yet: ask where and when the traveller wants to go, then show_search_results.',
          'get_my_favourites for the places they saved.',
        ];
      return unique(bookings.flatMap(booking => bookingSteps(booking, 'traveller')));
    }
    case 'get_booking':
    case 'show_booking': {
      const reader = (answer.cancellationNow as Row | undefined)?.by as 'traveller' | 'host' | undefined;
      return unique(bookingSteps(answer, reader));
    }
    case 'get_host_bookings':
    case 'show_host_dashboard': {
      const bookings = rowsOf(data);
      if (!bookings.length)
        return [
          'No booking in this range: get_my_listings to check each listing is published and complete (get_listing_checklist), and show_availability for its calendar.',
        ];
      return unique(bookings.flatMap(booking => bookingSteps(booking, 'host')));
    }
    case 'get_quote':
    case 'show_quote':
    case 'create_booking_quote': {
      const id = text(answer.id);
      if (!id) return [];
      return [
        `To book it, ask the person's approval (request_approval, operation "BookStay", with quoteId ${id}) before the quote expires (validUntil), then confirm_booking with the approval.`,
        'get_booking_conditions for the cancellation policy and house rules, if the person asks what they commit to.',
      ];
    }
    case 'search_accommodations':
    case 'show_search_results': {
      const listings = rowsOf(data);
      if (!listings.length)
        return [
          'Nothing matched: propose to widen the search (other dates, a nearby city or a wider area with search_places, a point around the city and a radius, a higher price, fewer amenities or settings).',
        ];
      return [
        'For a listing the person likes: show_listing_preview, get_accommodation_reviews for what travellers said, show_availability for its nights.',
        'Once dates and guests are known: create_booking_quote for the full price, then show_quote.',
        'favourite_listing to keep one for later.',
      ];
    }
    case 'get_accommodation_details':
    case 'show_listing_preview':
      return [
        'show_availability for its nights, get_accommodation_reviews for what travellers said.',
        'With dates and guests: create_booking_quote for the full price, then show_quote.',
      ];
    case 'get_my_listings': {
      const drafts = rowsOf(data).filter(listing => listing.status === 'draft');
      return unique(
        drafts.map(
          listing =>
            `The listing ${text(listing.id)}${text(listing.title) ? ` “${text(listing.title)}”` : ''} is a draft: get_listing_checklist to complete and publish it.`,
        ),
      );
    }
    default:
      return [];
  }
}

/** The steps, as the text an assistant reads beside the answer; none when there are none. */
export function nextStepsText(steps: string[]): string | undefined {
  if (!steps.length) return undefined;
  return [
    'Suggested next steps to propose to the person, in their language (each runs only once they agree; an operation that engages them runs on their approval):',
    ...steps.map(step => `- ${step}`),
  ].join('\n');
}
