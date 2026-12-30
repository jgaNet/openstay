import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { JsonSchema } from './table';

/**
 * The views of the MCP Apps extension (ADR 135): a tool whose fragment names a view (`mcp.ui`) is rendered by the host, when the
 * host renders views, in a sandboxed frame that loads the view's HTML from a `ui://` resource and is handed the tool's result
 * over the standard bridge (JSON-RPC over `postMessage`). A view is presentation and nothing else: it shows what the tool
 * answered, and asks for more only through the host, by calling a tool of this server, which is held to the same fragment, the
 * same caller and the same scopes as a call of the model; it never sees a token, reads no database and decides no rule.
 *
 * What a view shows of the answer — the fields it keeps (`pick`), less those it leaves out (`omit`) — is what the tool's output schema
 * and its result say, alike, so that what the model reads and what the frame shows are the same thing: a preview never carries what
 * is private to the host side, and a gallery carries the photos and what names them.
 */
export const UI_MIME_TYPE = 'text/html;profile=mcp-app';

export interface View {
  /** The name a fragment gives in `mcp.ui`. */
  name: string;
  /** The resource the host loads: a new URI for a change that breaks an older host's cached copy. */
  uri: string;
  title: string;
  description: string;
  /** The HTML file, relative to the repository's root: one self-contained document, its script and its styles inline. */
  file: string;
  /** The fields of the tool's answer the view leaves out, for the model as for the frame. */
  omit: string[];
  /** The only fields of the tool's answer the view keeps, when it keeps a few: all of them otherwise. */
  pick?: string[];
  /** For an answer that is a list (`items`), the fields of each entry the view leaves out. */
  omitEach?: string[];
  /**
   * The other tools of the server the view calls through the host (`tools/call`), beside the tools that render it, which it asks
   * again to refresh or to read another range: each is declared callable from a view, as every tool that renders one is.
   */
  calls?: string[];
  /** Whether the view draws maps from OpenStreetMap's tiles (ADR 187): their origin is then one its frame may load images from. */
  maps?: boolean;
  /** Whether the view shows pictures found on Wikimedia's media server (ADR 190): its origin is then one its frame may load from. */
  pictures?: boolean;
}

/** Where the pictures found for the places proposed are served from (ADR 190): Commons' files and their thumbnails. */
export const PICTURES_ORIGINS = ['https://upload.wikimedia.org', 'https://thumb.wikimedia.org'];

/** The tiles a view draws a map from, and what it credits for them (ADR 187): the answer carries them, the view holds no address. */
export const MAP_TILES = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap',
} as const;

/**
 * The address a view asks a route to a point at, from where the person is, and what says it is walked: the answer carries them, as it
 * carries the tiles, and the view holds no address. `{to}` is the destination, a point (`lat,lng`) or a place's name.
 */
export const ROUTE_TO = {
  url: 'https://www.google.com/maps/dir/?api=1&destination={to}',
  onFoot: '&travelmode=walking',
} as const;

/** Whether the view shows a field of the answer. */
const shows = (view: View, key: string): boolean => !view.omit.includes(key) && (!view.pick || view.pick.includes(key));

export const VIEWS: View[] = [
  {
    name: 'listing-preview',
    uri: 'ui://akoste/listing-preview-v6.html',
    title: 'Listing preview',
    description:
      'A listing as travellers will see it: its photos in a gallery, its description, prices, amenities and rules',
    file: join('mcp-apps', 'listing-preview.html'),
    // The instructions and the local tips are private to the booked traveller; the digest binds an approval, read by get_listing,
    // never shown.
    omit: ['arrivalInstructions', 'localTips', 'digest'],
  },
  {
    name: 'listing-gallery',
    uri: 'ui://akoste/listing-gallery-v6.html',
    title: 'Listing photos',
    description: 'The photos of a listing in its order, the first the cover, in a gallery that opens each one',
    file: join('mcp-apps', 'listing-gallery.html'),
    omit: [],
    pick: ['id', 'title', 'status', 'photos'],
  },
  {
    name: 'search-results',
    uri: 'ui://akoste/search-results-v6.html',
    title: 'Search results',
    description: 'The accommodations a search finds, as cards: cover, place, capacity, rating, price a night',
    file: join('mcp-apps', 'search-results.html'),
    omit: [],
  },
  {
    name: 'booking-summary',
    uri: 'ui://akoste/booking-summary-v6.html',
    title: 'Booking summary',
    description:
      'A quote or a booking as its reader may read it: the stay, each night, the lines and the total, its status and payment, what cancelling now would refund',
    file: join('mcp-apps', 'booking-summary.html'),
    // The digest binds an approval (ADR 100), which the model asks for with the read tool, never from a view; the other party's
    // contact is not a summary's to show.
    omit: ['digest', 'contact'],
  },
  {
    name: 'availability-calendar',
    uri: 'ui://akoste/availability-calendar-v6.html',
    title: 'Availability calendar',
    description: 'The nights of a listing month by month, each free, taken or blocked by an outside calendar',
    file: join('mcp-apps', 'availability-calendar.html'),
    omit: [],
  },
  {
    name: 'host-dashboard',
    uri: 'ui://akoste/host-dashboard-v6.html',
    title: 'Host dashboard',
    description:
      "A host's bookings over a range: the requests waiting, the arrivals and departures, the payments due, and each listing's occupancy",
    file: join('mcp-apps', 'host-dashboard.html'),
    omit: [],
    // The traveller's contact is not a dashboard's to show.
    omitEach: ['contact'],
    calls: ['get_my_listings', 'get_host_occupancy'],
  },
  {
    name: 'traveller-dashboard',
    uri: 'ui://akoste/traveller-dashboard-v1.html',
    title: 'Traveller dashboard',
    description:
      "A traveller's trips: the next stay, what is theirs to do (a payment due, an arrival to confirm, a request waiting), the stays to come, their favourites and their past trips",
    file: join('mcp-apps', 'traveller-dashboard.html'),
    // The digest binds an approval, read by get_booking, never shown; the host's contact is not a dashboard's to show.
    omit: [],
    omitEach: ['contact', 'digest'],
    calls: [
      'get_accommodation_details',
      'get_booking_payment',
      'get_arrival_instructions',
      'get_my_favourites',
      'get_unread_messages',
    ],
  },
  {
    name: 'photo-manager',
    uri: 'ui://akoste/photo-manager-v6.html',
    title: 'Photo manager',
    description:
      "A listing's photos in their order, each moved, made the cover or removed by the host, through the photo tools",
    file: join('mcp-apps', 'photo-manager.html'),
    omit: [],
    pick: ['id', 'title', 'status', 'photos'],
    calls: ['remove_listing_photo', 'reorder_listing_photos'],
  },
  {
    name: 'listing-editor',
    uri: 'ui://akoste/listing-editor-v6.html',
    title: 'Listing editor',
    description:
      "A listing's description and price, length of stay, house rules and amenities, each saved by the host through its tool",
    file: join('mcp-apps', 'listing-editor.html'),
    omit: [],
    pick: [
      'id',
      'title',
      'status',
      'description',
      'language',
      'defaultLanguage',
      'city',
      'capacity',
      'bedrooms',
      'beds',
      'bathrooms',
      'nightlyPrice',
      'cleaningFee',
      'currency',
      'cancellationPolicy',
      'minNights',
      'maxNights',
      'houseRules',
      'amenities',
    ],
    calls: ['describe_listing', 'set_stay_limits', 'declare_house_rules', 'declare_amenities'],
  },
  {
    name: 'traveller-passport',
    uri: 'ui://akoste/traveller-passport-v3.html',
    title: 'Traveller passport',
    description:
      "A traveller's passport as the host they ask sees it, with which elements are shown, the stamps of their stays and their travel preferences",
    file: join('mcp-apps', 'traveller-passport.html'),
    omit: [],
    calls: ['set_passport_visibility'],
  },
  {
    name: 'host-traveller-passport',
    uri: 'ui://akoste/host-traveller-passport-v3.html',
    title: 'Traveller passport, for the host',
    description:
      'The passport of a traveller who asked to stay, as their host reads it: the name and the visas, each element the traveller shows, their stamps and the reviews hosts left on them',
    file: join('mcp-apps', 'host-traveller-passport.html'),
    omit: [],
    calls: ['get_guest_reviews'],
  },
  {
    name: 'my-todo',
    uri: 'ui://akoste/my-todo-v1.html',
    title: 'What is due',
    description:
      'What is due now for a person, as a traveller and as a host, the most urgent first: each with what to do, asked of the assistant in one gesture',
    file: join('mcp-apps', 'my-todo.html'),
    omit: [],
  },
  {
    name: 'comparison',
    uri: 'ui://akoste/comparison-v1.html',
    title: 'Comparison',
    description:
      'Two or three accommodations side by side: what each offers, its terms, its rating and, with dates, the full price',
    file: join('mcp-apps', 'comparison.html'),
    omit: [],
  },
  {
    name: 'trip',
    uri: 'ui://akoste/trip-v4.html',
    title: 'Trip',
    description:
      'A trip as a calendar: each night the colour of its stage, then each stage with its dates and the accommodations free on them, each with the full price of the stay',
    file: join('mcp-apps', 'trip.html'),
    omit: [],
    // The host's messages, read in place from the « Maintenant » card; the person's own calendar on the trip's dates (ADR 193).
    calls: ['get_conversation', 'get_my_calendar', 'attach_calendar_entry_to_trip'],
    maps: true,
  },
  {
    name: 'stage-cards',
    uri: 'ui://akoste/stage-cards-v2.html',
    title: 'Stage cards',
    description:
      "A stage's outings or places to visit, one card at a time, the visits proposed to the group first: each kept as a visit or passed",
    file: join('mcp-apps', 'stage-cards.html'),
    omit: [],
    calls: ['get_trip', 'add_trip_visits', 'keep_trip_suggestion', 'pass_trip_suggestion', 'pass_stage_proposal'],
    pictures: true,
  },
  {
    name: 'activity-search',
    uri: 'ui://akoste/activity-search-v1.html',
    title: 'Activity search',
    description:
      'Things to do around a place on the days asked, without a trip: one card at a time to swipe: added to the personal calendar, attached to a trip covering its day, or passed; also what to do today where the person is',
    file: join('mcp-apps', 'activity-search.html'),
    omit: [],
    calls: ['add_calendar_entry', 'attach_calendar_entry_to_trip', 'get_my_calendar', 'pass_activity'],
    pictures: true,
  },
  {
    name: 'my-calendar',
    uri: 'ui://akoste/my-calendar-v1.html',
    title: 'My calendar',
    description:
      "The person's own calendar by list, day, week or month: their entries beside the stages and visits of their trips, booked apart from planned, overlaps flagged",
    file: join('mcp-apps', 'my-calendar.html'),
    omit: [],
    calls: [
      'get_my_calendar',
      'remove_calendar_entry',
      'attach_calendar_entry_to_trip',
      'detach_calendar_entry_from_trip',
    ],
  },
  {
    name: 'visit-guide',
    uri: 'ui://akoste/visit-guide-v2.html',
    title: 'Visit guide',
    description:
      "A visit's guide as a player (ADR 239): its steps in walking order with the person's own progress, the step they are at, the narration read aloud, the sources",
    file: join('mcp-apps', 'visit-guide.html'),
    omit: [],
    calls: [
      'get_trip_visit_guide',
      'start_trip_visit_guide',
      'complete_trip_visit_guide_step',
      'reset_trip_visit_guide_progress',
    ],
    // Each step's map, from the tiles the answer gives, and its photo from Wikimedia Commons.
    maps: true,
    pictures: true,
  },
];

export const viewNamed = (name: string): View | undefined => VIEWS.find(view => view.name === name);

const VERSIONED = /^ui:\/\/akoste\/([a-z-]+)-v(\d+)\.html$/;

/**
 * The view an earlier address of it names: a host keeps the tools it listed, and the template addresses they carried, until its
 * connection is refreshed (ChatGPT, ADR 226), so a view renamed `-v3` → `-v4` is still asked for at `-v3`. The earlier address is
 * served the view as it is now, rather than refused, which would leave the tool's answer with no frame. A later version than the
 * one served, or a name no view has, is no view.
 */
export function viewAt(uri: string): View | undefined {
  const asked = VERSIONED.exec(uri);
  if (!asked) return undefined;
  const view = viewNamed(asked[1]);
  const served = view && VERSIONED.exec(view.uri);
  return served && Number(asked[2]) <= Number(served[2]) ? view : undefined;
}

/** What the server needs to serve the views: where the photos it answers are read, the only origin a frame may load from. */
export interface AppsOptions {
  /** The origins of the photos' addresses (`https://storage.googleapis.com`, the CDN, the local stand-in), asked at each read. */
  photoOrigins: () => string[];
  /** Where the views' HTML files are, the repository's root by default. */
  root?: string;
  /**
   * The site's own origin (`https://…`), declared to ChatGPT as the views' domain (`openai/widgetDomain`): what « open in the app » and
   * links lead to; it chooses no sandbox, and it is not given under the standard's `ui.domain`, which a host may read as one.
   */
  domain?: string;
}

/** The output schema of a tool rendered by a view: the operation's, less what the view leaves out. */
export function viewOutput(output: JsonSchema | undefined, view: View): JsonSchema | undefined {
  if (!output) return output;
  const schema = output as { properties?: Record<string, unknown>; required?: string[] };
  if (!schema.properties) return output;
  const properties = Object.fromEntries(Object.entries(schema.properties).filter(([key]) => shows(view, key)));
  const list = properties.items as { type?: string; items?: JsonSchema } | undefined;
  if (view.omitEach?.length && list?.type === 'array' && list.items)
    properties.items = {
      ...list,
      items: viewOutput(list.items, { ...view, omit: view.omitEach, pick: undefined, omitEach: [] }),
    };
  return {
    ...output,
    properties,
    ...(schema.required && { required: schema.required.filter(key => shows(view, key)) }),
  } as JsonSchema;
}

/** The answer as the view's tool gives it: the operation's, as much of it as the view shows. */
export function asViewed(data: Record<string, unknown>, view: View): Record<string, unknown> {
  for (const key of Object.keys(data)) if (!shows(view, key)) delete data[key];
  if (view.omitEach?.length && Array.isArray(data.items))
    for (const entry of data.items)
      if (entry && typeof entry === 'object')
        for (const key of view.omitEach) delete (entry as Record<string, unknown>)[key];
  return data;
}

/**
 * The tool's `_meta` that links it to its view: the standard key, and ChatGPT's alias for it; and, since a view asks its tool again
 * (a refresh, another range), the tool declared callable from the view, as ChatGPT reads it.
 */
export function viewMeta(view: View): Record<string, unknown> {
  return {
    ui: { resourceUri: view.uri, visibility: ['model', 'app'] },
    'openai/outputTemplate': view.uri,
    'openai/widgetAccessible': true,
  };
}

/**
 * What a tool that a view calls through the host, and that renders no view, declares: callable by the model and by a view, as MCP
 * Apps says it (`ui.visibility`) and as ChatGPT reads it (`openai/widgetAccessible`, false when absent: ChatGPT does not pass on a
 * view's call to a tool that does not say it). Undefined for a tool no view calls.
 */
export function calledByViewMeta(tool: string): Record<string, unknown> | undefined {
  if (!VIEWS.some(view => view.calls?.includes(tool))) return undefined;
  return { ui: { visibility: ['model', 'app'] }, 'openai/widgetAccessible': true };
}

/**
 * The resource of a view, as `resources/list` lists it, with the policy of its frame: a host checks the list's entry and the content
 * read, preferring the content (MCP Apps), and both say the same.
 */
export function viewResource(
  view: View,
  photoOrigins: string[] = [],
  domain?: string,
): {
  uri: string;
  name: string;
  title: string;
  description: string;
  mimeType: string;
  _meta: Record<string, unknown>;
} {
  return {
    uri: view.uri,
    name: view.name,
    title: view.title,
    description: view.description,
    mimeType: UI_MIME_TYPE,
    _meta: viewContent(view, '', photoOrigins, domain)._meta,
  };
}

/**
 * The origins a frame may load images from: each address's origin, https only (a local stand-in on http is allowed on a loopback
 * host, for development), deduplicated; an address that is not a URL is no origin.
 */
export function photoOriginsOf(addresses: (string | undefined)[]): string[] {
  const origins = new Set<string>();
  for (const address of addresses) {
    if (!address) continue;
    try {
      const url = new URL(address);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) origins.add(url.origin);
    } catch {
      // Not an address: nothing may be loaded from it.
    }
  }
  return [...origins];
}

/**
 * Where the photos are read, as the composition root stores them: the bucket's public address (its CDN when one is set), else the
 * local stand-in's, served by this server.
 */
export function photoAddresses(store: {
  gcsBucket?: string;
  gcsPublicUrl?: string;
  localBaseUrl?: string;
}): (string | undefined)[] {
  return [
    store.gcsBucket
      ? (store.gcsPublicUrl ?? `https://storage.googleapis.com/${encodeURIComponent(store.gcsBucket)}`)
      : undefined,
    store.localBaseUrl,
  ];
}

/**
 * The content of a view as `resources/read` answers it: the HTML, and under `_meta.ui` the policy the host builds the frame's
 * Content Security Policy from — images from the photos' origins and, for a view that draws maps, OpenStreetMap's tiles (ADR 187), no connection of its own (the view reaches
 * the server through the host, never by `fetch`), no frame — and a border around it.
 */
export function viewContent(
  view: View,
  html: string,
  photoOrigins: string[],
  domain?: string,
): { uri: string; mimeType: string; text: string; _meta: Record<string, unknown> } {
  const origins = [
    ...photoOrigins,
    ...(view.maps ? [new URL(MAP_TILES.url).origin] : []),
    ...(view.pictures ? PICTURES_ORIGINS : []),
  ];
  return {
    uri: view.uri,
    mimeType: UI_MIME_TYPE,
    text: html,
    _meta: {
      ui: { csp: { connectDomains: [], resourceDomains: origins }, prefersBorder: true },
      // ChatGPT's own keys beside the standard's, for a client that reads only those.
      'openai/widgetCSP': { connect_domains: [], resource_domains: [...origins] },
      'openai/widgetPrefersBorder': true,
      ...(domain ? { 'openai/widgetDomain': domain } : {}),
    },
  };
}

/**
 * What every view shares, named in a view by `<style data-include="shared/…">` or `<script data-include="shared/…">`, and what a
 * view shares with the web client, by `<script data-include="static/…">` (the passport's ink stamps, web/static/ink-stamp.js).
 */
const INCLUDE = /<(style|script) data-include="(shared|static)\/([a-z-]+\.(?:css|js))"><\/\1>/g;

/**
 * The HTML of a view, read once at start, with what every view shares inlined where it names it (`mcp-apps/shared/`): the host is
 * served one document that loads nothing. A view or a shared file that is not there is a server that cannot start.
 */
export function loadViewHtml(view: View, root = process.cwd()): string {
  const html = readFileSync(join(root, view.file), 'utf8');
  return html.replace(INCLUDE, (_, tag: string, from: string, name: string) => {
    const shared = readFileSync(
      from === 'static' ? join(root, 'web', 'static', name) : join(root, 'mcp-apps', 'shared', name),
      'utf8',
    );
    return `<${tag}>\n${shared}\n</${tag}>`;
  });
}
