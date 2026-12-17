import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { VIEWS, type View, viewMeta } from './apps';
import type { ToolRefusal } from './AkosteMcpServer';

/**
 * The assistant's composed tools (ADR 170): what an assistant would otherwise put together from several calls — what is due now,
 * the dates a place is free in a period, two or three places side by side, what a host could do about their prices — answered in
 * one call by the transport, from the server's own tools, each asked as the caller, held to the same scopes and refusals, and
 * logged as any call. A composed tool decides no rule, writes nothing and keeps nothing: the tools it asks decide, and the steps
 * it proposes run, as any other, on the person's word or their approval. It reads the date from the one clock the wiring passes.
 */

type Row = Record<string, unknown>;

/** What a tool answered, as a composed tool reads it: its structured answer, or the refusal. */
export type Answer = { data: Row } | { refusal: ToolRefusal };

/** A tool of the server, asked as the caller. */
export type Ask = (tool: string, args: Record<string, unknown>) => Promise<Answer>;

export interface ComposedTool {
  tool: Tool;
  /** The view that renders the answer, when one does. */
  view?: View;
  /** Every tool it may ask: each is a tool the server serves, held by a test. */
  asks: string[];
  compose(args: Record<string, unknown>, ask: Ask, today: string): Promise<Answer>;
}

const rowsOf = (answer: Answer): Row[] => {
  if (!('data' in answer)) return [];
  const data = answer.data as { items?: unknown; listings?: unknown };
  const rows = Array.isArray(data.items) ? data.items : Array.isArray(data.listings) ? data.listings : [];
  return rows.filter((row): row is Row => typeof row === 'object' && row !== null);
};

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/** A day `days` after `day`, both YYYY-MM-DD, in UTC (Akoste's dates are days, never instants). */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The whole days from `from` to `to`, both YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The titles of listings by id, read once each (at most `limit`), as the caller may read them; a listing not read has none. */
async function titlesOf(ids: string[], ask: Ask, limit = 12): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const distinct = [...new Set(ids)].slice(0, limit);
  const read = await Promise.all(distinct.map(id => ask('get_accommodation_details', { listingId: id })));
  read.forEach((answer, index) => {
    const title = 'data' in answer ? text(answer.data.title) : undefined;
    if (title) titles.set(distinct[index], title);
  });
  return titles;
}

const meta = (
  invoking: string,
  invoked: string,
  scopes: string[] | null,
  risk: string,
  view?: View,
): Record<string, unknown> => ({
  securitySchemes: scopes ? [{ type: 'oauth2', scopes }] : [{ type: 'noauth' }],
  'openai/toolInvocation/invoking': invoking,
  'openai/toolInvocation/invoked': invoked,
  'akoste/composed': true,
  'akoste/risk': risk,
  'akoste/approval': 'none',
  ...(view ? viewMeta(view) : {}),
});

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const viewOf = (name: string): View => {
  const view = VIEWS.find(each => each.name === name);
  if (!view) throw new Error(`No view is called ${name}`);
  return view;
};

// ---------------------------------------------------------------------------------------------------------------------------------
// What is due now (show_my_todo)

/** One thing due, for the traveller or the host side, with the tool that answers it. */
export interface TodoItem {
  role: 'traveller' | 'host';
  kind:
    | 'pay'
    | 'arrival'
    | 'stay'
    | 'review-stay'
    | 'waiting'
    | 'answer-request'
    | 'arrival-instructions'
    | 'review-guest'
    | 'complete-listing'
    | 'messages';
  /** What it is about, in a few words: the place, or the conversation. */
  title: string;
  /** What is to do, in a sentence, for the model to say in the person's language. */
  detail: string;
  bookingId?: string;
  listingId?: string;
  conversationId?: string;
  /** When it falls due, when the answer says it: an ISO instant or a day. */
  dueBy?: string;
  /** The tool that takes the step. */
  tool: string;
  /** The operation to ask the person's approval for (request_approval), when the step engages them. */
  approval?: string;
}

/** The order of what is due: what lapses first, then what waits on the person, then what keeps. */
const URGENCY: TodoItem['kind'][] = [
  'pay',
  'answer-request',
  'arrival',
  'stay',
  'arrival-instructions',
  'messages',
  'review-stay',
  'review-guest',
  'complete-listing',
  'waiting',
];

function travellerItems(bookings: Row[], titles: Map<string, string>, today: string): TodoItem[] {
  const items: TodoItem[] = [];
  for (const booking of bookings) {
    const id = text(booking.id);
    const listingId = text(booking.listingId);
    if (!id) continue;
    const title = (listingId && titles.get(listingId)) ?? `booking ${id}`;
    const at = { bookingId: id, ...(listingId && { listingId }), title };
    const unpaid = booking.paidAt === null && Number(booking.total ?? 0) > 0;
    const checkIn = text(booking.checkIn) ?? '';
    const checkOut = text(booking.checkOut) ?? '';
    if (booking.status === 'requested') {
      items.push({
        role: 'traveller',
        kind: 'waiting',
        ...at,
        detail: 'A request waits for its host’s answer; send_message can add a word to the host.',
        ...(text(booking.expiresAt) && { dueBy: text(booking.expiresAt) }),
        tool: 'send_message',
      });
      continue;
    }
    if (booking.status !== 'confirmed') continue;
    if (unpaid && booking.stay !== 'past') {
      items.push({
        role: 'traveller',
        kind: 'pay',
        ...at,
        detail:
          'Confirmed but not paid: read get_booking_payment for the amount and the deadline, then ask the approval to pay it; unpaid by its deadline, the booking lapses.',
        tool: 'get_booking_payment',
        approval: 'PayBooking',
      });
      continue;
    }
    if (booking.stay === 'ongoing') {
      items.push({
        role: 'traveller',
        kind: 'stay',
        ...at,
        detail:
          'The stay is under way: the arrival instructions to get in; once in, confirm the arrival (on approval), or open a claim if something is wrong.',
        tool: 'get_arrival_instructions',
        approval: 'ConfirmArrival',
      });
    } else if (booking.stay === 'upcoming' && checkIn && daysBetween(today, checkIn) <= 7) {
      items.push({
        role: 'traveller',
        kind: 'arrival',
        ...at,
        detail: `The stay starts on ${checkIn}: read the arrival instructions, and ask the host anything before leaving.`,
        dueBy: checkIn,
        tool: 'get_arrival_instructions',
      });
    } else if (booking.stay === 'past' && checkOut && daysBetween(checkOut, today) < 14) {
      items.push({
        role: 'traveller',
        kind: 'review-stay',
        ...at,
        detail:
          'The stay is over: review it, if not done yet, while the review window is open (14 days after check-out).',
        dueBy: addDays(checkOut, 14),
        tool: 'review_stay',
      });
    }
  }
  return items;
}

async function hostItems(ask: Ask, today: string): Promise<TodoItem[]> {
  const listings = rowsOf(await ask('get_my_listings', {}));
  if (!listings.length) return [];
  const items: TodoItem[] = listings
    .filter(listing => listing.status === 'draft' && text(listing.id))
    .map(listing => ({
      role: 'host' as const,
      kind: 'complete-listing' as const,
      title: text(listing.title) ?? `listing ${text(listing.id)}`,
      listingId: text(listing.id)!,
      detail: 'A draft: follow get_listing_checklist to complete and publish it.',
      tool: 'get_listing_checklist',
    }));
  const titles = new Map(
    listings.flatMap(listing =>
      text(listing.id) && text(listing.title) ? [[text(listing.id)!, text(listing.title)!]] : [],
    ),
  );
  const bookings = rowsOf(await ask('get_host_bookings', { from: addDays(today, -14), to: addDays(today, 60) })).filter(
    booking => booking.elsewhere !== true,
  );
  const soon: Row[] = [];
  for (const booking of bookings) {
    const id = text(booking.id);
    const listingId = text(booking.listingId);
    if (!id) continue;
    const at = {
      bookingId: id,
      ...(listingId && { listingId }),
      title: (listingId && titles.get(listingId)) ?? `booking ${id}`,
    };
    const checkIn = text(booking.checkIn) ?? '';
    const checkOut = text(booking.checkOut) ?? '';
    if (booking.status === 'requested') {
      items.push({
        role: 'host',
        kind: 'answer-request',
        ...at,
        detail: `A request for ${checkIn} to ${checkOut} waits for the host: read the traveller (get_traveller_passport), then accept or decline it on approval before it expires.`,
        ...(text(booking.expiresAt) && { dueBy: text(booking.expiresAt) }),
        tool: 'get_traveller_passport',
        approval: 'AcceptBookingRequest',
      });
      continue;
    }
    if (booking.status !== 'confirmed') continue;
    if (checkIn >= today && daysBetween(today, checkIn) <= 14) soon.push(booking);
    else if (checkOut && checkOut <= today && daysBetween(checkOut, today) < 14)
      items.push({
        role: 'host',
        kind: 'review-guest',
        ...at,
        detail: 'The stay is over: review the guest, if not done yet, while the review window is open.',
        dueBy: addDays(checkOut, 14),
        tool: 'review_guest',
      });
  }
  // The arrivals of the next two weeks: the instructions to get in, when the host side wrote none (read for five at most).
  const read = await Promise.all(
    soon.slice(0, 5).map(booking => ask('get_arrival_instructions', { bookingId: text(booking.id) })),
  );
  read.forEach((answer, index) => {
    if (!('data' in answer) || answer.data.instructions !== null) return;
    const booking = soon[index];
    const listingId = text(booking.listingId);
    items.push({
      role: 'host',
      kind: 'arrival-instructions',
      bookingId: text(booking.id)!,
      ...(listingId && { listingId }),
      title: (listingId && titles.get(listingId)) ?? `booking ${text(booking.id)}`,
      detail: `A traveller arrives on ${text(booking.checkIn)} and no arrival instructions are written: set_arrival_instructions (how to get in, the keys, the code).`,
      dueBy: text(booking.checkIn),
      tool: 'set_arrival_instructions',
    });
  });
  return items;
}

async function messageItems(ask: Ask): Promise<TodoItem[]> {
  const unread = await ask('get_unread_messages', {});
  if (!('data' in unread) || !(Number(unread.data.total) > 0)) return [];
  const conversations = rowsOf(await ask('get_my_conversations', {})).filter(each => Number(each.unread) > 0);
  const titles = await titlesOf(
    conversations.map(each => text(each.listingId) ?? ''),
    ask,
    5,
  );
  return conversations.slice(0, 5).map(each => ({
    role: 'traveller' as const,
    kind: 'messages' as const,
    title: titles.get(text(each.listingId) ?? '') ?? 'a conversation',
    conversationId: text(each.id)!,
    ...(text(each.listingId) && { listingId: text(each.listingId) }),
    detail: `${Number(each.unread)} unread message(s): read the conversation and propose a reply in the other party’s language.`,
    tool: 'get_conversation',
  }));
}

const TODO_VIEW = viewOf('my-todo');

const TODO: ComposedTool = {
  view: TODO_VIEW,
  asks: [
    'get_my_bookings',
    'get_accommodation_details',
    'get_my_listings',
    'get_host_bookings',
    'get_arrival_instructions',
    'get_unread_messages',
    'get_my_conversations',
  ],
  tool: {
    name: 'show_my_todo',
    title: 'show my todo',
    description:
      'What is due now for the signed-in person, as a traveller and as a host, the most urgent first, each with what to do and ' +
      'the tool that does it: a booking to pay before it lapses, a request to answer before it expires, an arrival to prepare, ' +
      'arrival instructions to write, unread messages, a stay or a guest to review, a draft listing to complete. Call it at the ' +
      'start of a conversation with a signed-in person, and whenever they ask what they have to do or how things stand; shown ' +
      'as a list where the client renders views. Propose the first items; an item that engages them runs on their approval.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: {
      type: 'object',
      required: ['today', 'items'],
      properties: {
        today: { type: 'string', description: 'Akoste’s date, YYYY-MM-DD' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['role', 'kind', 'title', 'detail', 'tool'],
            properties: {
              role: { type: 'string', enum: ['traveller', 'host'] },
              kind: { type: 'string', enum: URGENCY },
              title: { type: 'string' },
              detail: { type: 'string' },
              bookingId: { type: 'string' },
              listingId: { type: 'string' },
              conversationId: { type: 'string' },
              dueBy: { type: 'string' },
              tool: { type: 'string' },
              approval: { type: 'string' },
            },
          },
        },
      },
    },
    annotations: READ_ONLY,
    _meta: meta(
      'Looking at what is due…',
      'What is due: ready',
      ['booking:read', 'accommodation:read', 'message:read'],
      'L1',
      TODO_VIEW,
    ),
  },
  async compose(_args, ask, today) {
    const mine = await ask('get_my_bookings', {});
    // The first answer says whether the caller may ask at all: a refusal for want of a caller or a scope is the tool's.
    if ('refusal' in mine) return mine;
    const bookings = rowsOf(mine);
    const titles = await titlesOf(
      bookings.map(booking => text(booking.listingId) ?? ''),
      ask,
    );
    const items = [
      ...travellerItems(bookings, titles, today),
      ...(await hostItems(ask, today)),
      ...(await messageItems(ask)),
    ].sort(
      (a, b) =>
        URGENCY.indexOf(a.kind) - URGENCY.indexOf(b.kind) || (a.dueBy ?? '9999').localeCompare(b.dueBy ?? '9999'),
    );
    return { data: { today, items } };
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------
// Flexible dates (search_flexible_dates)

const MAX_LISTINGS = 12;
const MAX_WINDOWS = 3;

/** The stays of `nights` nights inside a run of available nights, the earliest first, each starting after the last one ends. */
export function windowsOf(
  nights: { date: string; available: boolean }[],
  length: number,
): { checkIn: string; checkOut: string }[] {
  const windows: { checkIn: string; checkOut: string }[] = [];
  let run: string[] = [];
  const close = () => {
    for (let start = 0; start + length <= run.length; start += length)
      windows.push({ checkIn: run[start], checkOut: addDays(run[start + length - 1], 1) });
    run = [];
  };
  for (const night of nights) {
    if (night.available && (!run.length || addDays(run[run.length - 1], 1) === night.date)) run.push(night.date);
    else {
      close();
      if (night.available) run.push(night.date);
    }
  }
  close();
  return windows;
}

const SEARCH_VIEW = viewOf('search-results');

const FLEXIBLE: ComposedTool = {
  view: SEARCH_VIEW,
  asks: ['search_accommodations', 'check_availability', 'calculate_total_price'],
  tool: {
    name: 'search_flexible_dates',
    title: 'search flexible dates',
    description:
      'Search with flexible dates: the published accommodations (city or area, guests, budget, amenities, settings, as ' +
      'search_accommodations takes them) that have `nights` nights in a row free between `from` (included) and `to` ' +
      '(excluded, at most 62 days later, YYYY-MM-DD), each with up to three stays that fit (checkIn, checkOut) and the full ' +
      'price of the first, which the listing accepts. Use it whenever the person gives a period instead of dates (“a weekend in ' +
      'May”, “a week in July”); shown as cards where the client renders views. Then quote the stay they choose.',
    inputSchema: {
      type: 'object',
      required: ['from', 'to', 'nights'],
      properties: {
        from: { type: 'string', description: 'The first possible arrival, YYYY-MM-DD' },
        to: { type: 'string', description: 'The last possible departure, YYYY-MM-DD' },
        nights: { type: 'integer', minimum: 1, maximum: 30 },
        city: { type: 'string' },
        south: { type: 'string' },
        west: { type: 'string' },
        north: { type: 'string' },
        east: { type: 'string' },
        guests: { type: 'string' },
        maxPrice: { type: 'string' },
        amenities: { type: 'string' },
        settings: { type: 'string' },
        pets: { type: 'string' },
        free: { type: 'string' },
        sort: { type: 'string' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['order', 'listings', 'nights', 'from', 'to'],
      properties: {
        order: { type: 'string' },
        nights: { type: 'integer' },
        from: { type: 'string' },
        to: { type: 'string' },
        listings: { type: 'array', items: { type: 'object' } },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Looking for free dates…', 'Free dates found', null, 'L0', SEARCH_VIEW),
  },
  async compose(args, ask) {
    const from = String(args.from);
    const to = String(args.to);
    const nights = Number(args.nights);
    if (!DAY.test(from) || !DAY.test(to) || daysBetween(from, to) < nights || daysBetween(from, to) > 62)
      return {
        refusal: {
          error: 'InvalidPeriod',
          message: 'from and to are days (YYYY-MM-DD), to at most 62 days after from, with room for the nights asked',
          status: 400,
        },
      };
    const criteria = Object.fromEntries(
      Object.entries(args).filter(([key]) => !['from', 'to', 'nights'].includes(key)),
    );
    const searched = await ask('search_accommodations', criteria);
    if ('refusal' in searched) return searched;
    const candidates = rowsOf(searched)
      .filter(listing => listing.example !== true)
      .slice(0, MAX_LISTINGS);
    const found = await Promise.all(
      candidates.map(async listing => {
        const calendar = await ask('check_availability', { listingId: listing.id, from, to });
        if (!('data' in calendar)) return null;
        const free = rowsOf(calendar).map(night => ({ date: String(night.date), available: night.available === true }));
        // A stay fits when the listing would price it: its stay limits, its arrival days and its booking window decide.
        const windows: { checkIn: string; checkOut: string; total?: number; currency?: string }[] = [];
        for (const window of windowsOf(free, nights)) {
          if (windows.length >= MAX_WINDOWS) break;
          const price = await ask('calculate_total_price', {
            listingId: listing.id,
            ...window,
            guests: String(args.guests ?? '1'),
          });
          if ('data' in price)
            windows.push({ ...window, total: Number(price.data.total), currency: String(price.data.currency) });
        }
        return windows.length ? { ...listing, windows } : null;
      }),
    );
    return {
      data: {
        order: 'data' in searched ? (searched.data.order ?? 'default') : 'default',
        nights,
        from,
        to,
        listings: found.filter(Boolean),
      },
    };
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------
// Side by side (show_comparison)

const COMPARISON_VIEW = viewOf('comparison');

/** What a comparison shows of a listing: the facts a choice rests on, as the listing says them. */
const COMPARED = [
  'id',
  'title',
  'city',
  'country',
  'capacity',
  'bedrooms',
  'beds',
  'bathrooms',
  'nightlyPrice',
  'cleaningFee',
  'currency',
  'cancellationPolicy',
  'bookingMode',
  'minNights',
  'amenities',
  'settings',
  'rating',
  'photos',
  'free',
  'verified',
] as const;

const COMPARISON: ComposedTool = {
  view: COMPARISON_VIEW,
  asks: ['get_accommodation_details', 'calculate_total_price'],
  tool: {
    name: 'show_comparison',
    title: 'show comparison',
    description:
      'Two or three accommodations side by side, for anyone: capacity, rooms, price a night, cleaning fee, cancellation ' +
      'policy, booking mode, amenities, rating and, with dates and guests (checkIn, checkOut, YYYY-MM-DD, guests), the full ' +
      'price of the stay at each, or why one does not take it. Use it whenever the person hesitates between places; shown as ' +
      'a table where the client renders views. Then recommend one, with your reasons, and offer to quote it.',
    inputSchema: {
      type: 'object',
      required: ['listingIds'],
      properties: {
        listingIds: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 3 },
        checkIn: { type: 'string' },
        checkOut: { type: 'string' },
        guests: { type: 'string' },
        language: { type: 'string', description: 'The language to read the titles in, when the listing has it' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['listings'],
      properties: {
        checkIn: { type: 'string' },
        checkOut: { type: 'string' },
        guests: { type: 'string' },
        listings: { type: 'array', items: { type: 'object' } },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Comparing…', 'Comparison ready', null, 'L0', COMPARISON_VIEW),
  },
  async compose(args, ask) {
    const ids = [...new Set((args.listingIds as string[]) ?? [])];
    const stay =
      typeof args.checkIn === 'string' && typeof args.checkOut === 'string'
        ? { checkIn: args.checkIn, checkOut: args.checkOut, guests: String(args.guests ?? '1') }
        : undefined;
    const listings = await Promise.all(
      ids.map(async listingId => {
        const read = await ask('get_accommodation_details', {
          listingId,
          ...(typeof args.language === 'string' && { language: args.language }),
        });
        if ('refusal' in read) return { id: listingId, refused: read.refusal.error };
        const shown: Row = Object.fromEntries(
          COMPARED.filter(key => key in read.data).map(key => [key, read.data[key]]),
        );
        shown.photos = Array.isArray(read.data.photos) ? read.data.photos.slice(0, 1) : [];
        if (stay) {
          const price = await ask('calculate_total_price', { listingId, ...stay });
          shown.stay =
            'data' in price
              ? { total: price.data.total, currency: price.data.currency, nights: price.data.nights }
              : { refused: price.refusal.error, message: price.refusal.message };
        }
        return shown;
      }),
    );
    return { data: { ...(stay ?? {}), listings } };
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------
// A host's prices (get_pricing_advice)

/** One proposal about a listing's prices, with the tool that makes it, for the host to accept or not. */
export interface PricingAdvice {
  listingId: string;
  title: string;
  kind: 'last-minute' | 'gap-nights' | 'long-stays' | 'low-occupancy' | 'high-demand';
  /** Why, from the listing's own figures. */
  reason: string;
  /** What to propose, in a sentence the model says in the host's language. */
  proposal: string;
  tool: string;
  /** The arguments the tool would take, when the proposal is precise enough to say them. */
  args?: Row;
}

/** The free nights between two booked ones, at most two in a row: nights a stay limit may leave empty. */
export function gapsOf(nights: { date: string; available: boolean }[]): string[][] {
  const gaps: string[][] = [];
  let run: string[] = [];
  let bounded = false;
  for (const night of nights) {
    if (night.available) run.push(night.date);
    else {
      if (bounded && run.length > 0 && run.length <= 2) gaps.push(run);
      run = [];
      bounded = true;
    }
  }
  return gaps;
}

export function adviceOf(
  listing: Row,
  occupancy: Row | undefined,
  nights: { date: string; available: boolean }[],
  today: string,
): PricingAdvice[] {
  const listingId = String(listing.id);
  const title = text(listing.title) ?? listingId;
  const advice: PricingAdvice[] = [];
  const percent = occupancy ? Number(occupancy.occupancy) : undefined;
  const nextTwoWeeks = nights.filter(night => daysBetween(today, night.date) < 14);
  const freeSoon = nextTwoWeeks.filter(night => night.available).length;
  const lastMinute = listing.lastMinute as Row | null | undefined;
  if (freeSoon >= 4 && !lastMinute)
    advice.push({
      listingId,
      title,
      kind: 'last-minute',
      reason: `${freeSoon} of the next 14 nights are free and no last-minute discount is set.`,
      proposal:
        'A last-minute discount (for example 15 % within 7 days of arrival) to fill the nights that would stay empty.',
      tool: 'set_last_minute_discount',
      args: { listingId, withinDays: 7, percent: 15 },
    });
  const minNights = Number(listing.minNights ?? 1);
  const gaps = gapsOf(nights).filter(gap => gap.length < minNights);
  if (gaps.length)
    advice.push({
      listingId,
      title,
      kind: 'gap-nights',
      reason: `${gaps.length} gap(s) of free nights between two stays are shorter than the ${minNights}-night minimum: nobody can book them (${gaps
        .slice(0, 3)
        .map(gap => gap[0])
        .join(', ')}).`,
      proposal: `Lower the minimum stay (set_stay_limits) so these nights can be booked, or price them as a short season (set_seasonal_price).`,
      tool: 'set_stay_limits',
    });
  const discounts = listing.discounts as Row | undefined;
  if (
    discounts &&
    Number(discounts.weeklyPercent) === 0 &&
    Number(discounts.monthlyPercent) === 0 &&
    (percent ?? 100) < 50
  )
    advice.push({
      listingId,
      title,
      kind: 'long-stays',
      reason: 'No weekly or monthly discount is set, and the calendar has room for long stays.',
      proposal:
        'A weekly discount (for example 10 %) and a monthly one (for example 20 %) attract stays that fill a calendar at once.',
      tool: 'set_discounts',
      args: { listingId, weeklyPercent: 10, monthlyPercent: 20 },
    });
  if (percent !== undefined && percent < 30 && nights.length >= 28)
    advice.push({
      listingId,
      title,
      kind: 'low-occupancy',
      reason: `Only ${percent} % of the nights of the period are booked.`,
      proposal:
        'Check the price against similar places (search_accommodations in the same city), add photos or complete the description (get_listing_checklist), or price the quiet weeks lower (set_seasonal_price).',
      tool: 'set_seasonal_price',
    });
  if (percent !== undefined && percent >= 85)
    advice.push({
      listingId,
      title,
      kind: 'high-demand',
      reason: `${percent} % of the nights of the period are booked.`,
      proposal:
        'Demand is high: the nights still free could be priced higher (set_seasonal_price), or the booking window opened further ahead (set_booking_window).',
      tool: 'set_seasonal_price',
    });
  return advice;
}

const PRICING: ComposedTool = {
  asks: ['get_my_listings', 'get_host_occupancy', 'check_availability', 'get_accommodation_details'],
  tool: {
    name: 'get_pricing_advice',
    title: 'get pricing advice',
    description:
      'Advice on the prices of each published listing of the signed-in host, from its own calendar over the next `days` days ' +
      '(30 to 90, 60 by default): free nights soon and no last-minute discount, gaps shorter than the minimum stay that nobody ' +
      'can book, no discount for long stays, a low or a high occupancy. Each advice says why, what to propose and the tool that ' +
      'does it, with its arguments when they are precise. Use it when a host asks how to fill their calendar, earn more, or ' +
      'what to do about their prices. Propose; change a price only once the host agrees.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', minimum: 30, maximum: 90 } },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['from', 'to', 'advice'],
      properties: {
        from: { type: 'string' },
        to: { type: 'string' },
        listings: { type: 'array', items: { type: 'object' } },
        advice: { type: 'array', items: { type: 'object' } },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Reading the calendars…', 'Pricing advice ready', ['accommodation:read', 'booking:read'], 'L1'),
  },
  async compose(args, ask, today) {
    const from = today;
    const to = addDays(today, Number(args.days ?? 60));
    const mine = await ask('get_my_listings', {});
    if ('refusal' in mine) return mine;
    const published = rowsOf(mine)
      .filter(listing => listing.status === 'published')
      .slice(0, 10);
    const occupancy = await ask('get_host_occupancy', { from, to });
    const byListing = new Map(rowsOf(occupancy).map(row => [String(row.listingId), row]));
    const advice = (
      await Promise.all(
        published.map(async listing => {
          const [calendar, details] = await Promise.all([
            ask('check_availability', { listingId: listing.id, from, to }),
            ask('get_accommodation_details', { listingId: listing.id }),
          ]);
          const nights = rowsOf(calendar).map(night => ({
            date: String(night.date),
            available: night.available === true,
          }));
          return adviceOf(
            { ...listing, ...('data' in details ? details.data : {}) },
            byListing.get(String(listing.id)),
            nights,
            today,
          );
        }),
      )
    ).flat();
    return {
      data: {
        from,
        to,
        listings: published.map(listing => ({
          listingId: listing.id,
          title: listing.title,
          ...(byListing.get(String(listing.id)) ?? {}),
        })),
        advice,
      },
    };
  },
};

export const COMPOSED_TOOLS: ComposedTool[] = [TODO, FLEXIBLE, COMPARISON, PRICING];

export const COMPOSED_BY_NAME: ReadonlyMap<string, ComposedTool> = new Map(
  COMPOSED_TOOLS.map(composed => [composed.tool.name, composed]),
);
