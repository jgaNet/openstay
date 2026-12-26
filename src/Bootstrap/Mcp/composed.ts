import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { MAP_TILES, VIEWS, type View, viewMeta } from './apps';
import type { ToolRefusal } from './AkosteMcpServer';

/**
 * The assistant's composed tools (ADR 171): what an assistant would otherwise put together from several calls — what is due now,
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

/**
 * What the client said beside the call, in its `_meta`, that a composed tool may read: where the person roughly is, when the client
 * passes it (ChatGPT's `openai/userLocation`: a city's point, never a precise one). A hint, never a proof: a place the person names
 * comes first.
 */
export interface CallHints {
  location?: { name: string | null; lat: number; lng: number };
}

export interface ComposedTool {
  tool: Tool;
  /** The view that renders the answer, when one does. */
  view?: View;
  /** Every tool it may ask: each is a tool the server serves, held by a test. */
  asks: string[];
  compose(args: Record<string, unknown>, ask: Ask, today: string, hints?: CallHints): Promise<Answer>;
}

const coordinate = (value: unknown): number | undefined => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

/** The hints a call's `_meta` carries (ADR 233): ChatGPT's `openai/userLocation`, kept only when it gives a point on Earth. */
export function hintsOf(meta: unknown): CallHints {
  const location = (meta as Record<string, unknown> | null | undefined)?.['openai/userLocation'] as
    Record<string, unknown> | undefined;
  if (!location || typeof location !== 'object') return {};
  const lat = coordinate(location.latitude);
  const lng = coordinate(location.longitude);
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180) return {};
  const name = text(location.city) ?? text(location.region) ?? null;
  return { location: { name: name ? name.slice(0, 120) : null, lat, lng } };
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
    } else if (booking.stay === 'past' && checkOut && checkOut <= today && daysBetween(checkOut, today) <= 14) {
      items.push({
        role: 'traveller',
        kind: 'review-stay',
        ...at,
        detail:
          'The stay is over: review it, if not done yet, while the review window is open (from the check-out day, up to 14 days after it).',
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
    else if (checkOut && checkOut <= today && daysBetween(checkOut, today) <= 14)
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
      'What is due now for the signed-in person, as a traveller and as a host, the most urgent first, each with what to do and the tool that does it: a booking to pay before it lapses, a request to answer, arrival instructions, unread messages, a review, a draft to complete. Call it at the start of a conversation with a signed-in person and when they ask what to do or how things stand. Propose the first items; one that engages them runs on their approval.',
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
// Flexible places (search_places, and the places of search_flexible_dates)

/**
 * A place a person has in mind, as a search reads it: a city; a region or a département of France by its ISO 3166-2 code (FR-BRE, FR-29), the listings whose
 * address's postal code is in it; a point and how far around it (radiusKm, 30 by default, at most 300); or an area's four edges.
 * `label` names it in the answer, the place's own words otherwise.
 */
export interface Place {
  label?: string;
  city?: string;
  region?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  south?: number;
  west?: number;
  north?: number;
  east?: number;
}

const PLACE_SCHEMA = {
  type: 'object',
  description:
    'A city, a French region or département (FR-BRE, FR-29), a point with radiusKm (default 30) or an area; label names it',
  properties: {
    label: { type: 'string' },
    city: { type: 'string' },
    region: { type: 'string' },
    latitude: { type: 'number', minimum: -90, maximum: 90 },
    longitude: { type: 'number', minimum: -180, maximum: 180 },
    radiusKm: { type: 'number', minimum: 1, maximum: 300 },
    south: { type: 'number', minimum: -90, maximum: 90 },
    west: { type: 'number', minimum: -180, maximum: 180 },
    north: { type: 'number', minimum: -90, maximum: 90 },
    east: { type: 'number', minimum: -180, maximum: 180 },
  },
  additionalProperties: false,
} as const;

const PLACES_SCHEMA = { type: 'array', items: PLACE_SCHEMA, minItems: 1, maxItems: 5 } as const;

const KM_PER_DEGREE = 111.195;
const DEFAULT_RADIUS_KM = 30;
const MAX_RADIUS_KM = 300;
const MAX_PER_PLACE = 24;

const round = (value: number) => Math.round(value * 1e6) / 1e6;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The area around a point, `km` kilometres each way: the rectangle a search reads, its edges inside the map. */
export function areaAround(latitude: number, longitude: number, km: number) {
  const dLat = km / KM_PER_DEGREE;
  const dLon = km / (KM_PER_DEGREE * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01));
  return {
    south: round(clamp(latitude - dLat, -90, 90)),
    north: round(clamp(latitude + dLat, -90, 90)),
    west: round(clamp(longitude - dLon, -180, 180)),
    east: round(clamp(longitude + dLon, -180, 180)),
  };
}

/** An area grown by half its size on each side, inside the map: the next step when it finds nothing. */
export function widenArea(area: { south: number; west: number; north: number; east: number }) {
  const height = (area.north - area.south) / 2;
  const width = (area.east - area.west) / 2;
  return {
    south: round(clamp(area.south - height, -90, 90)),
    north: round(clamp(area.north + height, -90, 90)),
    west: round(clamp(area.west - width, -180, 180)),
    east: round(clamp(area.east + width, -180, 180)),
  };
}

type Searched = {
  place: Place;
  label: string;
  listings: Row[];
  widenedKm?: number;
  widenedTo?: Row;
  refusal?: ToolRefusal;
};

const hasArea = (place: Place) =>
  [place.south, place.west, place.north, place.east].every(edge => typeof edge === 'number');
const hasPoint = (place: Place) => typeof place.latitude === 'number' && typeof place.longitude === 'number';

const labelOf = (place: Place, index: number): string =>
  place.label?.trim() ||
  place.city?.trim() ||
  place.region?.trim() ||
  (hasPoint(place)
    ? `${place.latitude}, ${place.longitude} (${place.radiusKm ?? DEFAULT_RADIUS_KM} km)`
    : `area ${index + 1}`);

/** A place is one of the four: a city, a region, a point, or an area; the search decides the rest. */
const validPlace = (place: Place) =>
  Boolean(place.city?.trim()) || Boolean(place.region?.trim()) || hasPoint(place) || hasArea(place);

/** The criteria of a search, less what says where it is or when it is flexible: the same for every place. */
const criteriaOf = (args: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(args).filter(
      ([key]) =>
        !['places', 'widen', 'from', 'to', 'nights', 'city', 'region', 'south', 'west', 'north', 'east'].includes(key),
    ),
  );

/**
 * Each place searched with the same criteria, and, when `widen` and nothing was found anywhere, each point's radius doubled and each
 * area grown, twice at most: a city or a region is not widened (a nearby city or a point is what to propose). Each place says what it found and
 * how far it was widened.
 */
async function searchEach(places: Place[], criteria: Row, ask: Ask, widen: boolean): Promise<Searched[]> {
  const once = async (place: Place, index: number, step: number): Promise<Searched> => {
    const label = labelOf(place, index);
    let where: Row;
    let widenedKm: number | undefined;
    let widenedTo: Row | undefined;
    if (place.city?.trim()) where = { city: place.city.trim() };
    else if (place.region?.trim()) where = { region: place.region.trim() };
    else if (hasPoint(place)) {
      const km = Math.min((place.radiusKm ?? DEFAULT_RADIUS_KM) * 2 ** step, MAX_RADIUS_KM);
      if (step) widenedKm = km;
      where = areaAround(place.latitude!, place.longitude!, km);
    } else {
      let area = { south: place.south!, west: place.west!, north: place.north!, east: place.east! };
      for (let grown = 0; grown < step; grown++) area = widenArea(area);
      if (step) widenedTo = area;
      where = area;
    }
    const asked = Object.fromEntries(Object.entries(where).map(([key, value]) => [key, String(value)]));
    const answer = await ask('search_accommodations', { ...criteria, ...asked });
    if ('refusal' in answer) return { place, label, listings: [], refusal: answer.refusal };
    return {
      place,
      label,
      listings: rowsOf(answer).slice(0, MAX_PER_PLACE),
      ...(widenedKm !== undefined && { widenedKm }),
      ...(widenedTo && { widenedTo }),
    };
  };
  let searched = await Promise.all(places.map((place, index) => once(place, index, 0)));
  for (let step = 1; widen && step <= 2 && searched.every(each => each.listings.length === 0); step++) {
    const fixed = (place: Place) => Boolean(place.city?.trim() || place.region?.trim());
    if (!places.some(place => !fixed(place))) break;
    searched = await Promise.all(
      places.map((place, index) => (fixed(place) ? searched[index] : once(place, index, step))),
    );
  }
  return searched;
}

/**
 * The listings of every place, one from each in turn, each once, named by the place that found it first; by rating, or by nightly
 * price, when asked (each place's own answer is already in the order asked, by distance from its own centre for a distance).
 */
export function mergePlaces(searched: { label: string; listings: Row[] }[], byRating: boolean, byPrice = false): Row[] {
  const seen = new Set<string>();
  const merged: Row[] = [];
  const longest = Math.max(0, ...searched.map(each => each.listings.length));
  for (let rank = 0; rank < longest; rank++)
    for (const each of searched) {
      const listing = each.listings[rank];
      const id = listing && text(listing.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      merged.push({ ...listing, place: each.label });
    }
  if (byRating)
    merged.sort(
      (a, b) => Number((b.rating as Row | null)?.overall ?? 0) - Number((a.rating as Row | null)?.overall ?? 0),
    );
  else if (byPrice) merged.sort((a, b) => Number(a.nightlyPrice ?? 0) - Number(b.nightlyPrice ?? 0));
  return merged;
}

/** The places of a call, or a refusal by name for one that is none of a city, a region, a point or an area. */
function placesOf(args: Record<string, unknown>): Place[] | ToolRefusal {
  const places = (args.places as Place[] | undefined) ?? [];
  const bad = places.findIndex(place => !validPlace(place));
  if (bad >= 0)
    return {
      error: 'InvalidPlace',
      message: `places[${bad}] is none of a city, a region, a point (latitude and longitude) or an area (south, west, north, east)`,
      status: 400,
    };
  return places;
}

const placesAnswer = (searched: Searched[]) =>
  searched.map(each => ({
    label: each.label,
    found: each.listings.length,
    ...(each.widenedKm !== undefined && { widenedToKm: each.widenedKm }),
    ...(each.widenedTo && { widenedTo: each.widenedTo }),
    ...(each.refusal && { refused: each.refusal.error }),
  }));

const SEARCH_CRITERIA = {
  checkIn: { type: 'string' },
  checkOut: { type: 'string' },
  guests: { type: 'string' },
  maxPrice: { type: 'string' },
  amenities: { type: 'string' },
  settings: {
    type: 'string',
    description:
      'Comma-separated settings every listing has, from get_listing_settings (seaside, mountains, sea-view…)',
  },
  pets: { type: 'string' },
  free: { type: 'string' },
  instant: { type: 'string', description: '`true`: only the listings booked at once, without a request to the host' },
  cancellation: {
    type: 'string',
    enum: ['flexible', 'moderate'],
    description: 'The strictest cancellation policy kept: flexible, or moderate for flexible or moderate',
  },
  verified: { type: 'string', description: '`true`: only the listings an administrator verified' },
  minRating: { type: 'string', description: 'The lowest overall rating kept, 1 to 5; an unrated listing is left out' },
  deals: {
    type: 'string',
    description: '`true` with dates: only the listings whose stay has a weekly, monthly or last-minute discount',
  },
  writtenIn: {
    type: 'string',
    description: "A language's ISO 639-1 code: only the listings their host wrote in it (own text or translation)",
  },
  travelFrom: {
    type: 'string',
    description:
      'Where a journey starts, `latitude,longitude`: with travelMinutes, only the listings it reaches in time',
  },
  travelMinutes: { type: 'string', description: 'The longest journey, 1 to 240 minutes, with travelFrom' },
  travelMode: {
    type: 'string',
    enum: ['driving', 'cycling', 'walking', 'transit'],
    description: 'driving by default; transit is SNCF trains and coaches, leaving the morning of the arrival',
  },
  sort: { type: 'string', enum: ['default', 'rating', 'price', 'distance'] },
  language: { type: 'string' },
} as const;

const PLACES: ComposedTool = {
  view: viewOf('search-results'),
  asks: ['search_accommodations'],
  tool: {
    name: 'search_places',
    title: 'search places',
    description:
      'Search up to five places at once, with the same criteria for all: cities, points with radiusKm (“within 50 km of Bordeaux”; an hour’s drive is 60 to 80 km) or areas (four edges, decimal degrees). Use it when the person names a region, a wish (“the sea in the south-west”) or several places. Answers each place’s listings in turn. With widen (default), an empty search grows points and areas twice at most: say how far. A city is never widened: propose a point around it.',
    inputSchema: {
      type: 'object',
      required: ['places'],
      properties: {
        places: PLACES_SCHEMA,
        widen: { type: 'boolean' },
        ...SEARCH_CRITERIA,
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['order', 'listings', 'places'],
      properties: {
        order: { type: 'string' },
        listings: { type: 'array', items: { type: 'object' } },
        places: { type: 'array', items: { type: 'object' } },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Searching the places…', 'Places searched', null, 'L0', viewOf('search-results')),
  },
  async compose(args, ask) {
    const places = placesOf(args);
    if (!Array.isArray(places)) return { refusal: places };
    const searched = await searchEach(places, criteriaOf(args), ask, args.widen !== false);
    // Every place refused for the same reason (dates in the past, a criterion of the wrong form): the search's refusal is the tool's.
    if (searched.every(each => each.refusal)) return { refusal: searched[0].refusal! };
    const byRating = args.sort === 'rating';
    const order = ['rating', 'price', 'distance'].includes(String(args.sort)) ? String(args.sort) : 'default';
    return {
      data: {
        order,
        listings: mergePlaces(searched, byRating, args.sort === 'price'),
        places: placesAnswer(searched),
      },
    };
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
      'Search with a period instead of dates (“a weekend in May”): the published accommodations, with search_accommodations’ criteria (or places as search_places takes them), that have `nights` nights in a row free between `from` (included) and `to` (excluded, 62 days at most), each with up to three stays that fit and the full price of the first. Shown as cards where the client renders views. Then quote the stay the person chooses.',
    inputSchema: {
      type: 'object',
      required: ['from', 'to', 'nights'],
      properties: {
        from: { type: 'string', description: 'The first possible arrival, YYYY-MM-DD' },
        to: { type: 'string', description: 'The last possible departure, YYYY-MM-DD' },
        nights: { type: 'integer', minimum: 1, maximum: 30 },
        places: PLACES_SCHEMA,
        widen: { type: 'boolean' },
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
        instant: SEARCH_CRITERIA.instant,
        cancellation: SEARCH_CRITERIA.cancellation,
        verified: SEARCH_CRITERIA.verified,
        minRating: SEARCH_CRITERIA.minRating,
        deals: SEARCH_CRITERIA.deals,
        writtenIn: SEARCH_CRITERIA.writtenIn,
        travelFrom: SEARCH_CRITERIA.travelFrom,
        travelMinutes: SEARCH_CRITERIA.travelMinutes,
        travelMode: SEARCH_CRITERIA.travelMode,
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
    // A flexible place too (search_places): every place searched, their listings merged; otherwise the one city or area given.
    let placesFound: ReturnType<typeof placesAnswer> | undefined;
    let listed: Row[];
    let order: unknown = 'default';
    if (Array.isArray(args.places)) {
      const places = placesOf(args);
      if (!Array.isArray(places)) return { refusal: places };
      const each = await searchEach(places, criteriaOf(args), ask, args.widen !== false);
      if (each.every(one => one.refusal)) return { refusal: each[0].refusal! };
      listed = mergePlaces(each, args.sort === 'rating', args.sort === 'price');
      placesFound = placesAnswer(each);
    } else {
      const criteria = Object.fromEntries(
        Object.entries(args).filter(([key]) => !['from', 'to', 'nights', 'widen'].includes(key)),
      );
      const searched = await ask('search_accommodations', criteria);
      if ('refusal' in searched) return searched;
      listed = rowsOf(searched);
      order = searched.data.order ?? 'default';
    }
    const candidates = listed.filter(listing => listing.example !== true).slice(0, MAX_LISTINGS);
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
        order,
        nights,
        from,
        to,
        listings: found.filter(Boolean),
        ...(placesFound && { places: placesFound }),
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
      'Advice on the prices of each published listing of the signed-in host over the next `days` days (30 to 90, 60 by default): free nights soon, gaps shorter than the minimum stay, no long-stay discount, a low or high occupancy; each says why, what to propose and the tool that does it, with its arguments. Use it when a host asks how to fill their calendar or earn more. Propose; change a price only once the host agrees.',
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

// ---------------------------------------------------------------------------------------------------------------------------------
// A trip (plan_trip): one place or several in turn

const MAX_STAGES = 8;
const MAX_STAGE_NIGHTS = 14;
const MAX_TRIP_NIGHTS = 45;
const MAX_OPTIONS = 5;
const DEFAULT_OPTIONS = 3;

/** One stage of a trip: a place, as search_places takes it, and the nights spent there. */
export interface Stage extends Place {
  nights: number;
}

/** The days of each stage, one after the other from `start`: the check-out of a stage is the check-in of the next. */
export function stagesFrom(start: string, nights: number[]): { checkIn: string; checkOut: string }[] {
  let checkIn = start;
  return nights.map(count => {
    const stay = { checkIn, checkOut: addDays(checkIn, count) };
    checkIn = stay.checkOut;
    return stay;
  });
}

/** What a stage's option shows of a listing: what a choice rests on, its first photo only. */
const OPTION_FIELDS = [
  'id',
  'title',
  'city',
  'country',
  'rating',
  'nightlyPrice',
  'currency',
  'free',
  'verified',
] as const;

/** A trip's cheapest total: the cheapest option of every stage, when every stage has one and all are in one currency. */
export function cheapestOf(stages: { options: { total: number; currency: string }[] }[]) {
  if (!stages.length || stages.some(stage => !stage.options.length)) return null;
  const cheapest = stages.map(stage => stage.options.reduce((low, each) => (each.total < low.total ? each : low)));
  const currency = cheapest[0].currency;
  if (cheapest.some(each => each.currency !== currency)) return null;
  return { total: cheapest.reduce((sum, each) => sum + each.total, 0), currency };
}

const invalidTrip = (message: string): Answer => ({ refusal: { error: 'InvalidTrip', message, status: 400 } });

const TRIP_VIEW = viewOf('trip');

/** A stage's place as a kept trip names it (create_trip): its label or its city or region, its point or its area's centre. */
export function keptPlaceOf(place: Place, index: number): { name: string; lat: number | null; lng: number | null } {
  const name = text(place.label) || text(place.city) || text(place.region) || `${index + 1}`;
  if (typeof place.latitude === 'number' && typeof place.longitude === 'number')
    return { name, lat: place.latitude, lng: place.longitude };
  if ([place.south, place.west, place.north, place.east].every(each => typeof each === 'number'))
    return { name, lat: (place.south! + place.north!) / 2, lng: (place.west! + place.east!) / 2 };
  return { name, lat: null, lng: null };
}

const TRIP: ComposedTool = {
  view: TRIP_VIEW,
  asks: [
    'search_accommodations',
    'calculate_total_price',
    'get_travel_legs',
    'get_trip',
    'get_trip_now',
    'get_arrival_instructions',
    'get_accommodation_details',
    'get_booking_payment',
    'get_my_conversations',
  ],
  tool: {
    name: 'plan_trip',
    title: 'plan trip',
    description:
      'Plan a trip, one place or several in turn, from `start`: each stage a place as search_places takes it and its nights. Answers each stage’s dates and `leg` (distanceKm, minutes, estimated), up to `options` stays priced in full, the cheapest total, `keep`. Ask the order and nights when not given. It keeps nothing: once the person agrees, create_trip({ name, ...keep }), then quote and book each stage on its own approval. With `tripId` (get_my_trips), only stages without a booking are searched.',
    inputSchema: {
      type: 'object',
      properties: {
        tripId: {
          type: 'string',
          description: 'A kept trip (get_my_trips): its stages are planned, start and stages left out',
        },
        start: { type: 'string', description: 'The first arrival, YYYY-MM-DD' },
        stages: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STAGES,
          items: {
            ...PLACE_SCHEMA,
            required: ['nights'],
            properties: {
              ...PLACE_SCHEMA.properties,
              nights: { type: 'integer', minimum: 1, maximum: MAX_STAGE_NIGHTS },
            },
          },
        },
        options: { type: 'integer', minimum: 1, maximum: MAX_OPTIONS },
        mode: {
          type: 'string',
          enum: ['driving', 'cycling', 'walking', 'transit'],
          description:
            'How the legs between stages are travelled, for their distance and duration: driving unless said',
        },
        widen: { type: 'boolean' },
        guests: { type: 'string' },
        maxPrice: { type: 'string' },
        amenities: { type: 'string' },
        settings: SEARCH_CRITERIA.settings,
        pets: { type: 'string' },
        free: { type: 'string' },
        instant: SEARCH_CRITERIA.instant,
        cancellation: SEARCH_CRITERIA.cancellation,
        verified: SEARCH_CRITERIA.verified,
        minRating: SEARCH_CRITERIA.minRating,
        deals: SEARCH_CRITERIA.deals,
        writtenIn: SEARCH_CRITERIA.writtenIn,
        sort: SEARCH_CRITERIA.sort,
        language: { type: 'string' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['start', 'end', 'nights', 'stages'],
      properties: {
        start: { type: 'string' },
        end: { type: 'string' },
        nights: { type: 'integer' },
        guests: { type: 'string' },
        stages: { type: 'array', items: { type: 'object' } },
        cheapest: { type: ['object', 'null'] },
        trip: { type: 'object' },
        keep: { type: 'object' },
        visits: { type: 'array', items: { type: 'object' } },
        now: { type: ['object', 'null'] },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Planning the trip…', 'Trip planned', null, 'L0', TRIP_VIEW),
  },
  async compose(args, ask, today) {
    const wanted = Math.min(Math.max(Number(args.options ?? DEFAULT_OPTIONS) || DEFAULT_OPTIONS, 1), MAX_OPTIONS);
    const guests = String(args.guests ?? '1');
    const criteria = criteriaOf(
      Object.fromEntries(
        Object.entries(args).filter(([key]) => !['tripId', 'start', 'stages', 'options', 'mode'].includes(key)),
      ),
    );
    /** One stage searched on its dates: a point or an area that finds nothing is widened on its own. */
    const plan = async (place: Place, stay: { checkIn: string; checkOut: string }, nights: number) => {
      const [searched] = await searchEach([place], { ...criteria, ...stay }, ask, args.widen !== false);
      const options: (Row & { total: number; currency: string })[] = [];
      const candidates = searched.listings.filter(listing => listing.example !== true);
      // The listings are priced in turn until enough take the stay: its stay limits and arrival days decide.
      for (const listing of candidates.slice(0, wanted * 2)) {
        if (options.length >= wanted) break;
        const price = await ask('calculate_total_price', { listingId: listing.id, ...stay, guests });
        if (!('data' in price)) continue;
        const shown: Row = Object.fromEntries(
          OPTION_FIELDS.filter(key => key in listing).map(key => [key, listing[key]]),
        );
        shown.photos = Array.isArray(listing.photos) ? listing.photos.slice(0, 1) : [];
        options.push({ ...shown, total: Number(price.data.total), currency: String(price.data.currency) });
      }
      const [found] = placesAnswer([searched]);
      return { stage: { ...found, place: whereOf(place), ...stay, nights, options } as Row, refusal: searched.refusal };
    };

    const tripId = text(args.tripId);
    const mode = text(args.mode) || 'driving';
    if (tripId) return planKept(tripId, ask, guests, plan, today, mode);

    const start = String(args.start ?? '');
    const stages = Array.isArray(args.stages) ? (args.stages as Stage[]) : [];
    if (!DAY.test(start) || start < today) return invalidTrip('start is a day (YYYY-MM-DD), today or later');
    if (stages.length < 1 || stages.length > MAX_STAGES) return invalidTrip(`a trip has 1 to ${MAX_STAGES} stages`);
    const bad = stages.findIndex(
      stage => !Number.isInteger(stage.nights) || stage.nights < 1 || stage.nights > MAX_STAGE_NIGHTS,
    );
    if (bad >= 0) return invalidTrip(`stages[${bad}] spends 1 to ${MAX_STAGE_NIGHTS} nights`);
    const nights = stages.reduce((sum, stage) => sum + stage.nights, 0);
    if (nights > MAX_TRIP_NIGHTS) return invalidTrip(`a trip lasts ${MAX_TRIP_NIGHTS} nights at most`);
    const places = placesOf({
      places: stages.map(stage => Object.fromEntries(Object.entries(stage).filter(([key]) => key !== 'nights'))),
    });
    if (!Array.isArray(places)) return { refusal: { ...places, message: places.message.replace('places', 'stages') } };

    const days = stagesFrom(
      start,
      stages.map(stage => stage.nights),
    );
    const planned = await Promise.all(places.map((place, index) => plan(place, days[index], stages[index].nights)));
    // Every stage refused for the same reason (a criterion of the wrong form): the search's refusal is the tool's.
    if (planned.every(each => each.refusal)) return { refusal: planned[0].refusal! };
    const shown = planned.map(each => each.stage as Row & { options: { total: number; currency: string }[] });
    return {
      data: {
        start,
        end: days[days.length - 1].checkOut,
        nights,
        guests,
        stages: await withLegs(withRoutes(shown).stages, ask, mode),
        // The whole trip, stage after stage: its route and its map (ADR 191).
        journey: tripJourney(shown as Row[]),
        map: MAP_TILES,
        cheapest: cheapestOf(shown),
        keep: {
          stages: places.map((place, index) => ({ place: keptPlaceOf(place, index), ...days[index] })),
        },
      },
    };
  },
};

interface KeptStage {
  id: string;
  place: { name: string; lat: number | null; lng: number | null };
  checkIn: string;
  checkOut: string;
  nights: number;
  booking: { cancelled: boolean } | null;
  bookedElsewhere?: { name: string | null; address: string | null; reference: string | null } | null;
}

/**
 * Where a stage of a trip is, for a route on a map: its name, a city or a region, and its point when it has one; null for an area
 * with neither, which no route can reach.
 */
export function whereOf(place: Place): { name: string; lat: number | null; lng: number | null } | null {
  const name = place.label?.trim() || place.city?.trim() || place.region?.trim() || '';
  if (hasPoint(place)) return { name, lat: place.latitude!, lng: place.longitude! };
  return name ? { name, lat: null, lng: null } : null;
}

type Where = { name: string | null; lat: number | null; lng: number | null } | null | undefined;
const pointText = (where: Where): string | null =>
  where && typeof where.lat === 'number' && typeof where.lng === 'number'
    ? `${where.lat},${where.lng}`
    : where?.name?.trim() || null;

/**
 * A route on a map, the same address as a search's journey: from a place to another, or to a place from where the person is;
 * null when the place cannot be found. The trip's view opens it through the host: it holds no address of its own.
 */
export function directionsTo(to: Where, from?: Where): string | null {
  const destination = pointText(to);
  if (!destination) return null;
  const origin = pointText(from);
  return `https://www.google.com/maps/dir/?api=1${origin ? `&origin=${encodeURIComponent(origin)}` : ''}&destination=${encodeURIComponent(destination)}`;
}

/** Each stage its route from the stage before (the first from where the person is), each visit with a place its route to it. */
export function withRoutes(stages: Row[], visits?: Row[]): { stages: Row[]; visits?: Row[] } {
  return {
    stages: stages.map((stage, index) => ({
      ...stage,
      route: directionsTo(stage.place as Where, index > 0 ? (stages[index - 1].place as Where) : null),
    })),
    ...(visits && { visits: visits.map(visit => ({ ...visit, route: directionsTo(visit.place as Where) })) }),
  };
}

/**
 * Each stage after the first its `leg` from the stage before (ADR 229): `{ distanceKm, minutes, mode, source, estimated }`, measured by
 * the route service when one answers, estimated as the crow flies otherwise. A trip of one stage has no leg; when the legs cannot be
 * read, the stages are answered without them.
 */
export async function withLegs(stages: Row[], ask: Ask, mode: string): Promise<Row[]> {
  if (stages.length < 2) return stages;
  const points = stages.map(stage => {
    const place = stage.place as Where;
    return place && typeof place.lat === 'number' && typeof place.lng === 'number'
      ? { lat: place.lat, lng: place.lng }
      : null;
  });
  const answered = await ask('get_travel_legs', { points, mode });
  if (!('data' in answered)) return stages;
  const legs = (answered.data as { legs?: unknown }).legs;
  if (!Array.isArray(legs)) return stages;
  return stages.map((stage, index) =>
    index > 0 && legs[index - 1] ? { ...stage, leg: legs[index - 1] as Row } : stage,
  );
}

/** A route through several places in turn, on a map: the first the origin, the last the destination, at most 9 in between. */
export function directionsThrough(places: Where[]): string | null {
  const stops = places.map(pointText).filter((stop): stop is string => Boolean(stop));
  if (!stops.length) return null;
  if (stops.length === 1) return directionsTo({ name: stops[0], lat: null, lng: null });
  const [origin, ...rest] = stops;
  const destination = rest.pop()!;
  const between = rest.slice(0, 9);
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}` +
    (between.length ? `&waypoints=${encodeURIComponent(between.join('|'))}` : '')
  );
}

/**
 * The whole trip's journey: its route through every stage in order, and the points of its map, each stage numbered in turn (those
 * whose coordinates are known). A trip of one stage has no journey: null.
 */
export function tripJourney(
  stages: { label?: unknown; place?: unknown }[],
): { route: string | null; points: DayPoint[] } | null {
  if (stages.length < 2) return null;
  const places = stages.map(stage => stage.place as Where);
  const points = stages.flatMap((stage, index) => {
    const place = stage.place as Where;
    if (!place || typeof place.lat !== 'number' || typeof place.lng !== 'number') return [];
    const label = typeof stage.label === 'string' && stage.label ? stage.label : place.name || '';
    return [{ n: index + 1, label, kind: 'leg', lat: place.lat, lng: place.lng }];
  });
  return { route: directionsThrough(places), points };
}

/** A point of a day's map: a stage (where the day starts or ends) or a visit, numbered in the day's order. */
export interface DayPoint {
  n: number | null;
  label: string;
  kind: string;
  lat: number;
  lng: number;
}

/**
 * Each day of a trip with visits in places: its route, from the stage it starts at (the one left that day, else the one slept
 * at) through its visits in the day's order (by their time, those with none after) to the stage it ends at (the one slept at that
 * night, else its last visit), and the points of its map, those whose coordinates are known. A day whose visits have no place has
 * neither, and is left out.
 */
export function tripDays(
  stages: { label?: unknown; place?: unknown; checkIn?: unknown; checkOut?: unknown }[],
  visits: Row[] = [],
): { day: string; route: string | null; points: DayPoint[] }[] {
  const named = (stage: (typeof stages)[number]) => {
    const where = stage.place as Where;
    return where ? { ...where, name: where.name || String(stage.label ?? '') } : null;
  };
  const days = [...new Set(visits.map(visit => String(visit.day ?? '')).filter(Boolean))].sort();
  return days
    .map(day => {
      const stops = visits
        .filter(visit => visit.day === day && pointText(visit.place as Where))
        .sort(
          (a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || String(a.time ?? '').localeCompare(String(b.time ?? '')),
        );
      if (!stops.length) return { day, route: null, points: [] };
      const left = stages.find(stage => stage.checkOut === day);
      const slept = stages.find(stage => String(stage.checkIn) <= day && day < String(stage.checkOut));
      const start = left ?? slept;
      const route = stops.length
        ? directionsThrough(
            [start && named(start), ...stops.map(visit => visit.place as Where), slept && named(slept)].filter(Boolean),
          )
        : null;
      const located = (where: Where): where is { name: string; lat: number; lng: number } =>
        Boolean(where && typeof where.lat === 'number' && typeof where.lng === 'number');
      const ends = [start, slept].filter((stage, index, all) => stage && all.indexOf(stage) === index);
      const points: DayPoint[] = [
        ...ends
          .map(stage => named(stage!))
          .filter(located)
          .map(where => ({ n: null, label: where.name ?? '', kind: 'stage', lat: where.lat, lng: where.lng })),
        ...stops.flatMap((visit, index) => {
          const where = visit.place as Where;
          return located(where)
            ? [
                {
                  n: index + 1,
                  label: String(visit.title ?? ''),
                  kind: String(visit.kind ?? 'other'),
                  lat: where.lat,
                  lng: where.lng,
                },
              ]
            : [];
        }),
      ];
      return { day, route, points };
    })
    .filter(each => each.route || each.points.length);
}

/** A kept trip's place as a search takes it: its point when it has one, else its name as a city. */
export function placeOfStage(place: KeptStage['place']): Place {
  return place.lat !== null && place.lng !== null
    ? { label: place.name, latitude: place.lat, longitude: place.lng }
    : { label: place.name, city: place.name };
}

type Plan = (
  place: Place,
  stay: { checkIn: string; checkOut: string },
  nights: number,
) => Promise<{ stage: Row; refusal?: unknown }>;

/**
 * A kept trip (ADR 179): a stage with its booking, or booked elsewhere, is answered with it, the others are searched, the visits come
 * beside them.
 */
async function planKept(
  tripId: string,
  ask: Ask,
  guests: string,
  plan: Plan,
  today: string,
  mode: string,
): Promise<Answer> {
  const read = await ask('get_trip', { tripId });
  if (!('data' in read)) return read;
  const trip = read.data as { id: string; name: string; from: string; to: string; stages: KeptStage[]; visits: Row[] };
  if (!trip.stages.length) return invalidTrip('the trip has no stage yet: add its stages first (add_trip_stage)');
  const stages = await Promise.all(
    trip.stages.map(async stage => {
      const kept = { stageId: stage.id, booking: stage.booking, bookedElsewhere: stage.bookedElsewhere ?? null };
      if ((stage.booking && !stage.booking.cancelled) || kept.bookedElsewhere)
        return {
          ...kept,
          label: stage.place.name,
          place: stage.place,
          checkIn: stage.checkIn,
          checkOut: stage.checkOut,
          nights: stage.nights,
          options: [],
        };
      const { stage: planned } = await plan(
        placeOfStage(stage.place),
        { checkIn: stage.checkIn, checkOut: stage.checkOut },
        stage.nights,
      );
      return { ...planned, ...kept };
    }),
  );
  const searched = stages.filter(
    stage => !stage.bookedElsewhere && (!stage.booking || (stage.booking as { cancelled: boolean }).cancelled),
  );
  return {
    data: {
      trip: { id: trip.id, name: trip.name },
      // The server's day (Akoste's one clock): what "now" is when the person asks what to do.
      today,
      start: trip.from,
      end: trip.to,
      nights: trip.stages.reduce((sum, stage) => sum + stage.nights, 0),
      guests,
      ...(await (async () => {
        const routed = withRoutes(stages as Row[], trip.visits);
        return { ...routed, stages: await withLegs(routed.stages, ask, mode) };
      })()),
      // Each day with visits in places: its route and its map (ADR 187).
      days: tripDays(stages as Row[], trip.visits),
      // The whole trip, stage after stage: its route and its map (ADR 191).
      journey: tripJourney(stages as Row[]),
      // The trip's « now », from the day before it starts to its last day: the view's « Maintenant » card; null otherwise.
      now: await nowWithin(trip, ask, today),
      map: MAP_TILES,
      cheapest: cheapestOf(searched as unknown as { options: { total: number; currency: string }[] }[]),
    },
  };
}

/**
 * What to do now on a trip (ADR 188): the trip under way, or the next one, or the one given; its « now » as get_trip_now answers it
 * (the day and the local time, tonight's stage, the day's visits, the weather, what is left to settle), each of the day's visits with
 * its route from tonight's stage and whether its time has passed, the day's round through them, and the route to the next stage.
 */
const NOW: ComposedTool = {
  asks: [
    'get_my_trips',
    'get_trip_now',
    'get_arrival_instructions',
    'get_accommodation_details',
    'get_booking_payment',
    'get_my_conversations',
  ],
  tool: {
    name: 'what_to_do_now',
    title: 'what to do now',
    description:
      'What to do now on a trip the person keeps (the one under way or the next without `tripId`): the local time, tonight’s stage, the day’s visits with routes, the weather, sunrise and sunset, `problems`; for whoever booked it, tonight’s lodging with its private instructions and tips, the departure, payments due and unread messages. Answer the urgent first, then what to do from now, fitted to the weather; your own ideas as yours. Propose next steps with their tools. It changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        tripId: { type: 'string', description: 'A trip the person keeps (get_my_trips); by default the one under way' },
        asOf: { type: 'string', description: 'Test accounts only: the day (YYYY-MM-DD) or UTC time to read it on' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['trip', 'today', 'phase', 'visits', 'problems'],
      properties: {
        trip: { type: 'object' },
        today: { type: 'string' },
        localTime: { type: ['string', 'null'] },
        timeZone: { type: ['string', 'null'] },
        phase: { type: 'string', enum: ['before', 'during', 'after'] },
        stage: { type: ['object', 'null'] },
        nextStage: { type: ['object', 'null'] },
        leaving: { type: ['object', 'null'] },
        stay: { type: ['object', 'null'] },
        nextStay: { type: ['object', 'null'] },
        departure: { type: ['object', 'null'] },
        payments: { type: 'array', items: { type: 'object' } },
        messages: { type: 'array', items: { type: 'object' } },
        visits: { type: 'array', items: { type: 'object' } },
        dayRoute: { type: ['string', 'null'] },
        weather: { type: ['object', 'null'] },
        weatherMissing: { type: ['string', 'null'] },
        problems: { type: 'array', items: { type: 'object' } },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Looking at the trip now…', 'What to do now: ready', ['booking:read'], 'L1'),
  },
  async compose(args, ask, today) {
    // Another day, for a test account only (ADR 230): get_trip_now refuses it to anyone else, by name.
    const asOf = text(args.asOf) || undefined;
    const day = asOf && /^\d{4}-\d{2}-\d{2}/.test(asOf) ? asOf.slice(0, 10) : today;
    let tripId = text(args.tripId);
    if (!tripId) {
      const mine = await ask('get_my_trips', {});
      if ('refusal' in mine) return mine;
      tripId = tripNow(rowsOf(mine), day);
      if (!tripId)
        return {
          refusal: {
            error: 'NoTripUnderway',
            message: 'No trip of the person is under way or to come: plan one with plan_trip, keep it with create_trip',
            status: 404,
          },
        };
    }
    return nowOf(tripId, ask, day, asOf);
  },
};

/**
 * A kept trip's « now » as what to do now answers it: get_trip_now's read, each of the day's visits with its route from tonight's stage
 * and whether its time has passed, the day's round, the route to the next stage, and what Akoste knows of the lodgings for the person
 * who booked them. plan_trip shows it in the trip's view.
 */
async function nowOf(tripId: string, ask: Ask, today: string, asOf?: string): Promise<Answer> {
  const read = await ask('get_trip_now', asOf ? { tripId, asOf } : { tripId });
  if (!('data' in read)) return read;
  const now = read.data as Row & {
    localTime: string | null;
    stage: Row | null;
    nextStage: Row | null;
    leaving: Row | null;
    visits: Row[];
  };
  const from = (now.stage?.place ?? null) as Where | null;
  const visits: Row[] = (Array.isArray(now.visits) ? now.visits : []).map(visit => ({
    ...visit,
    route: visit.place ? directionsTo(visit.place as Where, from) : null,
    past: typeof visit.time === 'string' && typeof now.localTime === 'string' && visit.time < now.localTime,
  }));
  const located = visits.filter(visit => visit.place && !visit.past).map(visit => visit.place as Where);
  // The place's own day, as get_trip_now answers it.
  const day = typeof now.today === 'string' ? now.today : today;
  const tonight = bookedOn(now.stage);
  const next = bookedOn(now.nextStage);
  const left = bookedOn(now.leaving);
  const reached = next && String(now.nextStage?.checkIn) === nextDay(day) ? next : null;
  const [stay, nextStay, departure, payments, messages] = await Promise.all([
    tonight ? stayAt(tonight, day, ask) : null,
    reached ? stayAt(reached, day, ask) : null,
    left ? departureFrom(left, ask) : null,
    paymentsDue(
      [tonight, next].filter((booked): booked is Booked => booked !== null),
      ask,
    ),
    unreadAbout(
      [tonight, next, left].filter((booked): booked is Booked => booked !== null),
      ask,
    ),
  ]);
  return {
    data: {
      ...now,
      stay,
      nextStay,
      departure,
      payments,
      messages,
      visits,
      dayRoute: located.length ? directionsThrough(from ? [from, ...located, from] : located) : null,
      nextStage: now.nextStage ? { ...now.nextStage, route: directionsTo(now.nextStage.place as Where, from) } : null,
    },
  };
}

/** A kept trip's « now » from the day before it starts to its last day, or null: a « now » that is refused is not the plan's refusal. */
async function nowWithin(trip: { id: string; from: string; to: string }, ask: Ask, today: string): Promise<Row | null> {
  if (today < addDays(trip.from, -1) || today > trip.to) return null;
  const now = await nowOf(trip.id, ask, today);
  return 'data' in now ? now.data : null;
}

/** A stage's booking on Akoste, as what to do now reads it: kept only while it is not cancelled. */
interface Booked {
  bookingId: string;
  listingId: string | null;
  listingTitle: string | null;
  checkIn: string;
}

function bookedOn(stage: Row | null): Booked | null {
  const booking = stage?.booking as Row | null | undefined;
  if (!stage || !booking || booking.cancelled || typeof booking.id !== 'string') return null;
  return {
    bookingId: booking.id,
    listingId: typeof booking.listingId === 'string' ? booking.listingId : null,
    listingTitle: typeof booking.listingTitle === 'string' ? booking.listingTitle : null,
    checkIn: String(stage.checkIn),
  };
}

function nextDay(day: string): string {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/**
 * A lodging booked on Akoste, for the person who booked it: when they may arrive, the host's instructions and local tips, and whether
 * the arrival can be confirmed now. Another member, or a stay not yet readable, has it with `missing`, the rule that refused it.
 */
async function stayAt(booked: Booked, today: string, ask: Ask): Promise<Row> {
  const base = {
    bookingId: booked.bookingId,
    listingTitle: booked.listingTitle,
    arrivingToday: booked.checkIn === today,
  };
  const read = await ask('get_arrival_instructions', { bookingId: booked.bookingId });
  if (!('data' in read)) return { ...base, missing: read.refusal.error };
  const arrival = read.data as Row;
  return {
    ...base,
    arrivesAt: arrival.arrivesAt ?? null,
    timeZone: arrival.timeZone ?? null,
    instructions: arrival.instructions ?? null,
    localTips: arrival.localTips ?? null,
    confirmable: arrival.confirmable === true,
    missing: null,
  };
}

/** The lodging left today and the time to leave it by, as its house rules say (HH:MM, the listing's time). */
async function departureFrom(booked: Booked, ask: Ask): Promise<Row> {
  const base = { bookingId: booked.bookingId, listingTitle: booked.listingTitle, leaveBefore: null };
  if (!booked.listingId) return base;
  const read = await ask('get_accommodation_details', { listingId: booked.listingId });
  if (!('data' in read)) return base;
  const rules = (read.data as Row).houseRules as Row | undefined;
  return { ...base, leaveBefore: typeof rules?.checkOutBefore === 'string' ? rules.checkOutBefore : null };
}

/** The payments still due, or waiting on an action, of the bookings given; a booking the caller cannot read, or that owes nothing yet, has none. */
async function paymentsDue(bookings: Booked[], ask: Ask): Promise<Row[]> {
  const read = await Promise.all(bookings.map(booked => ask('get_booking_payment', { bookingId: booked.bookingId })));
  return read.flatMap((answer, i) => {
    if (!('data' in answer)) return [];
    const payment = answer.data as Row;
    if (payment.status !== 'due' && payment.status !== 'requires_action') return [];
    return [
      {
        bookingId: bookings[i].bookingId,
        listingTitle: bookings[i].listingTitle,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        dueBy: payment.dueBy ?? null,
      },
    ];
  });
}

/** The caller's conversations about the listings given that hold messages they have not read. */
async function unreadAbout(bookings: Booked[], ask: Ask): Promise<Row[]> {
  const titles = new Map(bookings.filter(b => b.listingId).map(b => [b.listingId as string, b.listingTitle]));
  if (!titles.size) return [];
  const read = await ask('get_my_conversations', {});
  if (!('data' in read)) return [];
  return rowsOf(read)
    .filter(conversation => titles.has(String(conversation.listingId)) && Number(conversation.unread) > 0)
    .map(conversation => ({
      conversationId: conversation.id,
      listingId: conversation.listingId,
      listingTitle: titles.get(String(conversation.listingId)) ?? null,
      unread: conversation.unread,
    }));
}

/** The trip under way on a day, else the next one to start: its id, or none. */
export function tripNow(trips: Row[], today: string): string | undefined {
  const dated = trips
    .filter(trip => typeof trip.id === 'string' && typeof trip.from === 'string' && typeof trip.to === 'string')
    .sort((a, b) => String(a.from).localeCompare(String(b.from)));
  const under = dated.find(trip => String(trip.from) <= today && today <= String(trip.to));
  const next = dated.find(trip => String(trip.from) > today);
  return (under ?? next)?.id as string | undefined;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Things to do today, where the person is (show_things_to_do_today)

/** Where today's things to do are looked for, and how that place was known (ADR 233). */
export type Around =
  | { source: 'given'; name: string | null }
  | { source: 'stage'; name: string | null; tripId: string; tripName: string | null }
  | { source: 'client'; name: string | null };

/**
 * Things to do today where the person is (ADR 233): « Que faire aujourd'hui ? ». The place is the one the person gave (lat, lng);
 * else tonight's stage of the trip under way (get_my_trips, get_trip_now); else the point the client passed beside the call (a city's,
 * ChatGPT's `openai/userLocation`); else it is refused by name, for the assistant to ask where. Then the outings and the places to visit
 * around it today, as search_activities answers them, shown by the activity search's view with `around` saying where and how it was
 * known. It writes nothing: what the person keeps is kept, on their gesture, by the tools the view asks.
 */
const TODAY: ComposedTool = {
  view: viewOf('activity-search'),
  asks: ['get_my_trips', 'get_trip_now', 'search_activities'],
  tool: {
    name: 'show_things_to_do_today',
    title: 'things to do today',
    description:
      'Things to do today where the person is (« Que faire aujourd’hui ? »), as cards to swipe: the place given (lat, lng, place), else tonight’s stage of their trip under way, else the rough place their client passed. `around` says which: say it. PlaceUnknown: ask where they are, find its point with search_places, call again. Keep what they choose with add_calendar_entry, pass what they refuse with pass_activity.',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', description: 'Where the person said they are: its latitude' },
        lng: { type: 'number', description: 'Its longitude' },
        place: { type: 'string', description: 'Its name, as the person said it' },
        lang: { type: 'string', enum: ['fr', 'en'], description: 'The language of the answers: fr (default) or en' },
      },
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      required: ['around', 'place', 'from', 'to', 'events', 'sights'],
      properties: {
        around: { type: 'object' },
        place: { type: 'object' },
        from: { type: 'string' },
        to: { type: 'string' },
        days: { type: 'array', items: { type: 'string' } },
        events: { type: 'array', items: { type: 'object' } },
        sights: { type: 'array', items: { type: 'object' } },
        source: { type: ['object', 'null'] },
      },
    },
    annotations: READ_ONLY,
    _meta: meta('Looking around you…', 'Things to do today: ready', ['booking:read'], 'L1', viewOf('activity-search')),
  },
  async compose(args, ask, today, hints) {
    const lang = text(args.lang);
    const given = coordinate(args.lat) !== undefined && coordinate(args.lng) !== undefined;
    let point: { name: string | null; lat: number; lng: number } | null = given
      ? { name: text(args.place)?.slice(0, 120) ?? null, lat: args.lat as number, lng: args.lng as number }
      : null;
    let around: Around | null = point ? { source: 'given', name: point.name } : null;
    if (!point) {
      // Tonight's stage of the trip under way: only a trip whose days hold today, never the next one.
      const mine = await ask('get_my_trips', {});
      if ('refusal' in mine) return mine;
      const under = rowsOf(mine).find(
        trip =>
          typeof trip.id === 'string' &&
          typeof trip.from === 'string' &&
          typeof trip.to === 'string' &&
          trip.from <= today &&
          today <= trip.to,
      );
      if (under) {
        const now = await ask('get_trip_now', { tripId: under.id as string });
        const stage = 'data' in now ? (now.data.stage as Row | null) : null;
        const where = (stage?.place ?? null) as Where;
        if (where && typeof where.lat === 'number' && typeof where.lng === 'number') {
          point = { name: where.name ?? null, lat: where.lat, lng: where.lng };
          around = {
            source: 'stage',
            name: point.name,
            tripId: under.id as string,
            tripName: text(under.name) ?? null,
          };
        }
      }
    }
    if (!point && hints?.location) {
      point = hints.location;
      around = { source: 'client', name: point.name };
    }
    if (!point || !around)
      return {
        refusal: {
          error: 'PlaceUnknown',
          message:
            'Where the person is today is not known: ask them, find its point with search_places, and call again with lat, lng and place',
          status: 422,
        },
      };
    const found = await ask('search_activities', {
      lat: point.lat,
      lng: point.lng,
      ...(point.name ? { place: point.name } : {}),
      from: today,
      to: today,
      ...(lang ? { lang } : {}),
    });
    if ('refusal' in found) return found;
    return { data: { around, ...found.data } };
  },
};

export const COMPOSED_TOOLS: ComposedTool[] = [TODO, PLACES, FLEXIBLE, COMPARISON, PRICING, TRIP, NOW, TODAY];

export const COMPOSED_BY_NAME: ReadonlyMap<string, ComposedTool> = new Map(
  COMPOSED_TOOLS.map(composed => [composed.tool.name, composed]),
);
