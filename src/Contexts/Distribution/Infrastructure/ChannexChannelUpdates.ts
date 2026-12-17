import { createHash, timingSafeEqual } from 'node:crypto';

import { ChannelUpdateReading, IChannelUpdates } from '@Contexts/Distribution/Application/Ports/IChannelUpdates';
import { ChannelChange, ChannelUpdate } from '@Contexts/Distribution/Domain/Connection/ChannelUpdate';
import { dayAfter, parseDay } from '@Contexts/Distribution/Domain/Night';

/** The most decimals a currency has (ISO 4217): a `fraction_size` above is not read. */
const MAX_FRACTION_SIZE = 3;

/** The name a connection gives Channex. */
export const CHANNEX = 'channex';

type Json = Record<string, unknown>;

/**
 * Channex's updates, as its Open Channel API pushes them to a channel (`POST …/changes/`, read from docs.channex.io, "Open Channel
 * API"): `{ data: [{ type: "changes_notification", attributes: { request_id, hotel_code, changes: [...] } }] }`, each change an
 * `availability_changes` (room_type_id, rate_plan_id, date_from, date_to, availability) or a `restriction_changes` (room_type_id,
 * rate_plan_id, date_from, date_to, rates [{ rate: "200.00", currency, fraction_size, occupancy? }], closed_to_arrival,
 * closed_to_departure, min_stay_arrival or min_stay, stop_sell, min_stay_through, max_stay).
 *
 * Channex holds the request with the key the channel gave it, sent in the `api-key` header: compared here with `secret`, the one Akoste
 * configured (CHANNEX_WEBHOOK_KEY). Without one nothing can be believed, and nothing is accepted. The Open Channel API signs no body
 * and dates no request: the key says the request is Channex's, never which property's. The property is said by `hotel_code`, which
 * Channex's docs call the channel's own property id and which the hotel enters in Channex when it adds the channel (for a certified
 * Open Channel–based channel, the only setting it enters): Akoste draws it per connection, so that it proves the property is the host's
 * who was given it (ADR 162). What the key carries is still bounded in the domain (prices held to the room type's own, request ids kept
 * a week, ADR 156).
 *
 * What is not verified against a test property (ADR 151's open hot spot): whether `date_to` is the last night (read so here) or the day
 * after; whether each change item is the object itself or wraps it under its key (both are read); whether `fraction_size` is the number
 * of decimals of `rate` (read so, 2 when absent, 0 to 3 only); which entry of a per-person rate is the room's price (the one without `occupancy`, else
 * the largest). `stop_sell`, `min_stay_through` and `max_stay` have no word in Distribution and are not read. Channex says no time an
 * update was sent: it is the time it is received.
 */
export class ChannexChannelUpdates implements IChannelUpdates {
  readonly channel = CHANNEX;

  constructor(private readonly secret: string | undefined) {}

  read(rawBody: string, headers: Record<string, string | string[] | undefined>): ChannelUpdateReading {
    if (!this.secret) return { outcome: 'unconfigured' };
    const given = headers['api-key'];
    if (typeof given !== 'string' || !sameKey(given, this.secret)) return { outcome: 'refused' };

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { outcome: 'unreadable' };
    }
    const data = (body as Json | null)?.data;
    if (!Array.isArray(data)) return { outcome: 'unreadable' };

    const updates: ChannelUpdate[] = [];
    for (const item of data as Json[]) {
      const attributes = item?.attributes as Json | undefined;
      if (item?.type !== 'changes_notification' || !attributes) return { outcome: 'unreadable' };
      const { request_id: requestId, hotel_code: hotelCode, changes } = attributes;
      if (typeof requestId !== 'string' || typeof hotelCode !== 'string' || !Array.isArray(changes)) {
        return { outcome: 'unreadable' };
      }
      updates.push({ requestId, hotelCode, sentAt: null, changes: changes.flatMap(changesOf) });
    }
    return { outcome: 'updates', updates };
  }
}

/** Whether two keys are the same, in a time that does not tell how much of them is. */
function sameKey(given: string, wanted: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(wanted).digest();
  return timingSafeEqual(a, b);
}

/** One item of `changes`, as the changes it carries, in Distribution's words; what is not one is left out. */
function changesOf(item: unknown): ChannelChange[] {
  if (typeof item !== 'object' || item === null) return [];
  const json = item as Json;
  const wrapped = [
    ...asList(json.availability_changes).map(each => availabilityOf(each)),
    ...asList(json.restriction_changes).flatMap(each => restrictionsOf(each)),
  ];
  if (wrapped.length > 0) return wrapped.filter((each): each is ChannelChange => each !== null);
  // An item that is the change itself: an availability says how many rooms, a restriction anything else.
  const bare = 'availability' in json ? [availabilityOf(json)] : restrictionsOf(json);
  return bare.filter((each): each is ChannelChange => each !== null);
}

function asList(value: unknown): Json[] {
  if (Array.isArray(value)) return value.filter(each => typeof each === 'object' && each !== null) as Json[];
  return typeof value === 'object' && value !== null ? [value as Json] : [];
}

/** The nights of a change: `date_from` to `date_to`, the last night, as [from, the day after the last). */
function nightsOf(json: Json): { from: string; to: string } | null {
  const from = json.date_from;
  const last = json.date_to ?? json.date_from;
  if (!parseDay(from) || !parseDay(last) || (last as string) < (from as string)) return null;
  return { from: from as string, to: dayAfter(last as string) };
}

function availabilityOf(json: Json): ChannelChange | null {
  const nights = nightsOf(json);
  if (!nights || typeof json.room_type_id !== 'string' || typeof json.availability !== 'number') return null;
  return { kind: 'availability', channelRoomTypeId: json.room_type_id, ...nights, rooms: json.availability };
}

function restrictionsOf(json: Json): ChannelChange[] {
  const nights = nightsOf(json);
  if (!nights || typeof json.room_type_id !== 'string' || typeof json.rate_plan_id !== 'string') return [];
  const ids = { channelRoomTypeId: json.room_type_id, channelRateId: json.rate_plan_id, ...nights };
  const changes: ChannelChange[] = [];

  const rate = roomRate(json.rates);
  if (rate) changes.push({ kind: 'rates', ...ids, ...rate });

  const minStay = json.min_stay_arrival ?? json.min_stay;
  const closedToArrival = typeof json.closed_to_arrival === 'boolean' ? json.closed_to_arrival : null;
  const closedToDeparture = typeof json.closed_to_departure === 'boolean' ? json.closed_to_departure : null;
  // A least stay of 0 is read as none, which Distribution says as 1 night.
  const minNightsFromArrival = typeof minStay === 'number' ? Math.max(1, minStay) : null;
  if (closedToArrival !== null || closedToDeparture !== null || minNightsFromArrival !== null) {
    changes.push({ kind: 'restrictions', ...ids, minNightsFromArrival, closedToArrival, closedToDeparture });
  }
  return changes;
}

/** The room's price among a rate's entries, in the minor unit of its currency: the entry with no occupancy, else the largest. */
function roomRate(rates: unknown): { price: number; currency: string } | null {
  const entries = asList(rates).filter(each => typeof each.currency === 'string' && each.rate !== undefined);
  if (entries.length === 0) return null;
  const entry =
    entries.find(each => each.occupancy === undefined) ??
    [...entries].sort((a, b) => Number(b.occupancy) - Number(a.occupancy))[0];
  const amount = Number(entry.rate);
  if (!Number.isFinite(amount)) return null;
  // A currency has 0 to 3 decimals (ISO 4217): any other fraction_size is not one Akoste can read, and the price is said as none, which
  // the connection flags as invalid rather than multiply by 10 to a power the sender chose (ADR 156).
  const decimals = entry.fraction_size === undefined ? 2 : entry.fraction_size;
  if (!Number.isInteger(decimals) || (decimals as number) < 0 || (decimals as number) > MAX_FRACTION_SIZE) {
    return { price: Number.NaN, currency: entry.currency as string };
  }
  return { price: Math.round(amount * 10 ** (decimals as number)), currency: entry.currency as string };
}
