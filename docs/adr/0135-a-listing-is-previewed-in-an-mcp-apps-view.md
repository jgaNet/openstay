# 135. A listing is previewed in an MCP Apps view, a presentation adapter over the same read

> Amended by [ADR 216](0216-a-views-second-tool-is-listed-to-a-client-that-renders-views.md): a view's second tool is listed only to a client that renders views, or that has not said.

## Context

On 8 December 2026 the owner asked for a native presentation layer on the MCP channel, compatible with ChatGPT and with any
other host: views rendered in the conversation, built on the MCP Apps extension rather than on a host's own API, starting with
a read-only `show_listing_preview` that shows a listing with its real photos, description, amenities, prices, rules and status,
and a gallery. The views are presentation: no business rule, no database, the use cases, the checks and the contracts reused;
OAuth unchanged, no token handed to a view, the approvals of ADR 100 untouched, the content security policy kept to what is
needed, the private arrival instructions never in a preview; a client that renders no view served as before.

What the server had (audit): one tool per exposure fragment (ADR 101) over the transport's table of operations, each answering
the route's shape (`structuredContent` and the same JSON as text); `resources` listing JSON only (the rates, and templates over
`GetListing`, `GetCalendar`, `GetStayPrice`, `GetTransparency`); `_meta` read from the fragment (ADR 113), with ChatGPT's keys
where they exist (`openai/fileParams`, `openai/toolInvocation/*`). `GetListing` is the read every channel uses: published to
anyone, any state to the host and their organisation, `NotFound` otherwise; it answers `arrivalInstructions` to the host side.
The photos are addresses of the bucket (`https://storage.googleapis.com/<bucket>`, or `GCS_PHOTOS_PUBLIC_URL`), or of this
server for the local stand-in.

What the extension says (the specification, stable since 2026-01-26; OpenAI's Apps SDK pages, read on 8 December 2026):

- A tool is linked to its view by `_meta.ui.resourceUri`, a `ui://` resource whose content is `text/html;profile=mcp-app`;
  ChatGPT "implements the open MCP Apps standard" and reads `_meta["openai/outputTemplate"]` as an optional alias.
  `_meta.ui.visibility` (`["model", "app"]` by default) says who may call the tool: the model, the view, or both.
- The content's `_meta.ui.csp` (`connectDomains`, `resourceDomains`, `frameDomains`, `baseUriDomains`) is what the host builds
  the frame's policy from; what it does not name is refused (`default-src 'none'`). `resourceDomains` is `img-src` among others.
- The view and the host speak JSON-RPC 2.0 over `postMessage`: `ui/initialize` (the host answers its context: theme, locale,
  style variables, display mode), `ui/notifications/initialized`, then the host's `tool-input` and `tool-result`; the view may
  call `tools/call`, which the host forwards to the server on the same connection, with the person's credentials, which the view
  never sees. `host-context-changed`, `size-changed` and `resource-teardown` complete it.
- A tool rendered in a view "MUST return meaningful content" for a host that renders none. ChatGPT treats a resource's URI as
  a cache key: a breaking change is published at a new URI.
- Not settled by the sources: whether ChatGPT sends the `io.modelcontextprotocol/ui` capability at `initialize`, and whether
  ChatGPT's model reads `structuredContent` (the specification says no, OpenAI's reference says yes).

## Decision

- **A view is named by the fragment.** `mcp.ui: listing-preview` in an exposure fragment says the tool's answer is rendered in
  that view; `validateExposures()` refuses a view the server does not have, and a view over a command (a view over a command
  would show what the person has not approved yet; ADR 100). The views are data in `src/Bootstrap/Mcp/apps.ts` (name, `ui://`
  URI with a version, HTML file, what it leaves out); their HTML is in `mcp-apps/`, one self-contained document each.
- **`show_listing_preview` is a second exposure of `GetListing`**, not a new operation: the same handler, the same caller, the
  same refusals, the same scopes (none: anyone may read a published listing). It is the one tool with `_meta.ui`; the others,
  and the listing resource (`openstay://accommodations/{id}`, served by `get_accommodation_details`), are unchanged.
- **What a view leaves out is left out everywhere.** The preview leaves out `arrivalInstructions`: from the tool's output
  schema and from its answer, so the model and the frame read the same thing, to the host as to anyone. `get_accommodation_details`
  still answers them to the host side.
- **Standard keys first.** The tool carries `_meta.ui = { resourceUri, visibility: ["model", "app"] }` and ChatGPT's alias
  `openai/outputTemplate`; no `window.openai`. The content carries `_meta.ui.csp = { connectDomains: [], resourceDomains: <the
  photos' origins> }` and `prefersBorder`. The origins are those the composition root stores the photos at (the bucket's, its
  CDN's, or this server's for the stand-in on a loopback host), https only otherwise; nothing else may be loaded.
- **The view fetches nothing.** It shows the result it is handed, puts the host's text in as text, never as markup, loads the
  photos lazily from their addresses, says which could not be loaded (gone, expired, an origin not named) and puts no image in
  their place, says when there is none. It asks for the listing again only through the host (`tools/call` of
  `show_listing_preview`, its **Refresh**), so the call is held to the same fragment and the same caller as the model's. It
  follows the host's theme and locale (French and English), fits a phone, and reports its height.
- **No capability gate.** The tool answers the same `content` and `structuredContent` to every client; a host that renders
  no view reads the JSON as before. The instructions tell the model to call the preview again after a photo is added, removed or
  reordered.

## Consequences

- One HTTP API, one rule set: the preview adds no route, no query, no rule; the inventory is unchanged.
- The view's HTML is served from the repository's `mcp-apps/` at start; a missing file is a server that does not start.
- `exposure.spec.ts` and `apps.spec.ts` hold the fragment and the view; `apps.http.e2e.spec.ts` holds, over `POST /mcp`, the
  discovery, the resource, the policy, the photos loading from the origin it names, the draft refused to others and the answer
  without the arrival instructions; `tests/site/mcp-app.browser.mjs` holds the view in a real browser, inside a host that speaks
  the bridge under the policy a host builds: the photos, the missing ones, the gallery, the refresh, a refusal, light and dark,
  phone and desktop, axe.
- Not done here, and planned in this order, each a slice of its own with its view and its tests: `BookingSummary` over a quote and a booking (done, see below); `BookingCalendar`
  over the nights (done, see below); `HostDashboard` over the host's listings and bookings (done, see below); `PhotoManager` (done, see below) and `ListingEditor` (done, see below), the first views
  that act, through the existing tools and, for what engages the person, the approval page of ADR 100, never around it.
- `_meta.ui.domain`, which OpenAI asks for when a plugin with views is submitted to its directory, is set at submission, once
  its meaning for the sandbox's origin is confirmed against OpenAI's migration note; it is not needed in developer mode.
- Proven by suites, not yet in a host: the MCP Inspector and ChatGPT, on the desktop and on a phone, after a deployment
  (`plugins/openstay/README.md`).

## Amendment: the gallery, and what the views share (8 December 2026)

- **`show_listing_photos`**, a third exposure of `GetListing`, renders in the view `listing-gallery`
  (`ui://openstay/listing-gallery-v2.html`): the photos in their order, the first marked as the cover, each with its format and
  size, opened in the same viewer as the preview's, and **Full screen** asked of the host (`ui/request-display-mode`) where it
  offers it. A view may keep only some fields (`pick`): the gallery keeps `id`, `title`, `status` and `photos`, in its output
  schema and its answer alike.
- **Refreshed after a change, never in place of it.** The photo tools (`upload_listing_photos`, `add_listing_photo`,
  `reorder_listing_photos`, `remove_listing_photo`) stay commands without a view, as OpenAI advises (the render tool alone carries
  `_meta.ui`): the instructions ask the model to call `show_listing_photos` after one of them, and the view's **Refresh** asks
  it again through the host. A refresh says what changed since the photos the view showed, by their ids: added, removed, order
  changed, or nothing.
- **What every view shares is written once**, in `mcp-apps/shared/` (`view.css`, `view.js`: the bridge, the host's context, a
  result or a refusal, the refresh, the frame's height, elements from text, amounts, sizes, the gallery), and inlined by the
  server where a view names it (`<script data-include="shared/view.js">`), so that the host is still served one document that
  loads nothing. `yarn plugin:views` prints the views as served; the browser suite renders those.

## Amendment: the search results and the listing card (8 December 2026)

- **`show_search_results`**, a second exposure of `SearchListings`, renders in the view `search-results`
  (`ui://openstay/search-results-v2.html`): the same criteria as `search_accommodations`, the same listings in the same order
  (published only, as the search decides), each as a card. `search_accommodations` keeps no view, so it stays the tool the model
  reads and chains; the instructions say to show what a search finds with `show_search_results`.
- **The card (`ListingCard`) is shared** (`card()` in `mcp-apps/shared/view.js`), for the views to come that list listings: the
  cover photo, lazily loaded, or « Photo indisponible » or « Pas encore de photo », never a stand-in; the title as text; place,
  capacity, the rating as the person's language writes it, « Vérifiée », « Démonstration, non réservable »; the price a night in
  its currency, the indicative price in another where the search gave one, the cleaning fee.
- **What was searched for is said in words**, from the tool's input, and **Search again** runs the same search through the host.
- **A preview is asked for in the conversation, not opened by the view.** **See the preview** sends the person's request
  (`ui/message`: « Montre-moi l'aperçu de l'annonce « … » (id) »): the model then calls `show_listing_preview`, with the person's
  connection, as for anything else they ask. The view calls no tool to open a listing, and says whether the host passed the
  request on.
- No map: tiles come from another origin, which the policy would have to name; a map is a decision of its own.

## Amendment: the booking summary (8 December 2026)

- **`show_quote` and `show_booking`**, second exposures of `GetQuote` and `GetBooking`, render in one view, `booking-summary`
  (`ui://openstay/booking-summary-v2.html`), which tells them apart by what they answered (a booking has a status) and reads
  again with the tool that answered it. They keep the reads' caller (signed in), scope (`booking:read`) and risk (L1): a quote
  is its traveller's only, a booking its traveller's, its host's or its organisation's, refused by name to anyone else.
- **What the summary shows is what OpenStay answered**: the stay, the house rules' times, each line (its label in the person's
  language, a line for a third party marked so), each night's price, the total in the listing's currency and the indicative
  total in another; for a quote, until when its price is held; for a booking, its status, its payment (due by, verified or
  not, disputed, a transfer's proof, what was refunded), its cancellation, and what cancelling it now would refund the reader
  (`cancellationNow`). The view computes no price, judges no deadline against its own clock and decides no rule.
- **The summary leaves out the digest and the other party's contact** (`omit`), from the schema and the answer alike: the
  digest binds an approval (ADR 100), which the model asks for from `get_quote` or `get_booking`, never from a view; an email
  is not a summary's to show.
- **The summary books, pays and cancels nothing.** **Réserver ce séjour**, **Payer la réservation** and **Annuler la
  réservation** send the person's request in the conversation (`ui/message`); the model then reads the digest and asks for
  their approval on OpenStay's page, where the operation runs. Paying is offered to the traveller of a confirmed booking whose
  payment is due, cancelling while the booking is requested or confirmed, nothing once it is over; the view says that each is
  confirmed on the approval page.

## Amendment: the availability calendar (8 December 2026)

- **`show_availability`**, a second exposure of `GetCalendar`, renders in the view `availability-calendar`
  (`ui://openstay/availability-calendar-v2.html`): the same input and the same nights as `check_availability` (anyone, L0),
  month by month, Monday first, each night free, taken, or blocked by an outside calendar, as OpenStay answered it, with a
  legend and the count of free nights. The view reads no clock: it marks no day as past and decides nothing about a night.
- **Another month is a read through the host**: **Mois précédent** and **Mois suivant** call the same tool with the next range
  (`tools/call`), which becomes the view's input; the shared kit gains `read(args)` for it, a refresh with other arguments.
- **Dates are a request, not a quote.** The person picks a free night to arrive and the day they leave (which may be a taken
  night: they leave that morning); dates that include a night that is not free are said so and offer nothing. **Demander un
  devis pour ces dates** sends the request in the conversation (`ui/message`); the model asks for the quote, which decides
  whether the stay can be had and at what price. Prices per night stay with the quote (`GetNightlyPrices` is another context's
  read, and a view renders one tool's answer).

## Amendment: the host dashboard (8 December 2026)

- **`show_host_dashboard`**, a second exposure of `GetHostBookings` (signed in, `booking:read`, L1), renders in the view
  `host-dashboard` (`ui://openstay/host-dashboard-v2.html`): over the range the model gives, the requests waiting, the arrivals
  and departures, the payments still due, counted from what was answered, and each listing with its status and occupancy. The
  view reads no clock: the range is the model's, and **Période précédente** and **Période suivante** read one of the same length.
- **A view may read beside the tool it renders**, through the host, with the person's connection, and is held to the same
  caller and scopes as the model: the dashboard names the listings with `get_my_listings` and shows their occupancy with
  `get_host_occupancy` (the shared kit's `call(name, args)`). Two reads in the frame join nothing on the server: no composite
  query is added, and when either is refused or not passed on, the view says so and shows the bookings by listing id. It
  shows only a listing's title and status of what `get_my_listings` answers.
- **A list's entries may leave fields out too** (`omitEach`): the dashboard leaves the traveller's contact out of each
  booking, from the output schema and the answer alike.
- **Accepting, declining and opening a booking are the person's request** in the conversation (`ui/message`); accepting runs
  on their approval (ADR 100), as from any channel.
- Found on the way: an account that is not a host reading what a host reads was answered 400 over MCP and 403 over REST; the
  server now answers a query's `NotAHost` with 403, as every controller does.

## Amendment: the photo manager, the first view that acts (8 December 2026)

- **`manage_listing_photos`**, a fourth exposure of `GetListing` (signed in, `accommodation:read`, L1), renders in the view
  `photo-manager` (`ui://openstay/photo-manager-v2.html`), which keeps the listing's id, title, status and photos (`pick`): the
  photos in their order, the first the cover, each with **Avant**, **Après**, **Couverture** and **Retirer**.
- **A view acts by running a tool of the server through the host, on the person's gesture** (the shared kit's
  `command(name, args)`): **Avant**, **Après** and **Couverture** run `reorder_listing_photos` with the whole order, **Retirer**
  runs `remove_listing_photo` after a second tap in the view. The call is the host's, on the person's connection, held to the
  same caller, scopes and rules as the model's: the listing decides, and refuses by name an order that is not its photos, a
  photo it no longer has, an account that is not its host. The view shows what each answer gives — the photos in their new
  order, or the refusal with « Actualisez » — and keeps nothing else.
- **What a view may run is bounded**: only a tool whose fragment needs no approval (`approval: none`); a tool that engages the
  person (publishing, booking, paying, accepting) is the person's request in the conversation, approved on OpenStay's page
  (ADR 100). `apps.spec.ts` holds it: every tool a view's script names is a tool of the server, and none needs an approval.
- **Adding photos stays the model's**: **Ajouter des photos** sends the request in the conversation, where the client takes
  the files (`upload_listing_photos`) or the model opens an upload link (`open_photo_upload_link`).

## Amendment: the listing editor (8 December 2026)

- **`edit_listing`**, a fifth exposure of `GetListing` (signed in, `accommodation:read`, L1), renders in the view
  `listing-editor` (`ui://openstay/listing-editor-v2.html`), which keeps by `pick` what the forms edit and nothing else: the
  arrival instructions and the approval's digest are left out of the schema and the answer.
- **Four forms, each saved by its tool on the host's gesture** (`command`): the description and prices (`describe_listing`),
  the length of stay (`set_stay_limits`), the house rules (`declare_house_rules`), the amenities (`declare_amenities`). Each
  form sends the fields as the tool takes them, and shows what the tool answers, or its refusal by name (`UnknownAmenity`,
  `StayLimitsInverted`, …) in that form, with nothing kept beside it. The frame checks shapes only (a number, a required
  field): which values are allowed stays the listing's to decide (API-BODY-SHAPE).
- **A translation is never overwritten**: read in another language than the listing's default, the description is shown and
  not sent; **Modifier la langue par défaut** reads the listing in its default language.
- **The amenities offered are the shared kernel's list**, held equal by `apps.spec.ts`; an amenity the listing already has
  outside it is shown, checked, and kept.
- **No form is submitted**: a sandboxed frame without `allow-forms` refuses a submission, so each form saves with a button and
  Enter in a field, and the browser's validity check runs first.
- **Publishing is never the view's**: **Demander la publication**, on a draft only, sends the request in the conversation; the
  model reads the checklist, shows the preview, and the host approves on OpenStay's page (ADR 100).
- Found on the way, by a guard over every view: the preview handed its frame the listing's `digest`, which binds an approval of
  its publication; the preview now leaves it out too (`get_listing`, which renders in no view, still answers it). The guard
  holds that no tool with a view has, at any depth of its output schema, the arrival instructions, a digest, the other
  party's contact or a credential.
- With it, every view planned by this decision is done; what remains is the proof in a host, after a deployment.


## Amendment: the photos in ChatGPT, and the views' second version (9 December 2026)

- Reported: the photos did not show in ChatGPT, though the policy served allowed their origin (`https://storage.googleapis.com`).
  The policy is now said everywhere a host may read it: `_meta.ui.csp` on the content read and on the list's entry (MCP Apps:
  a host checks both, preferring the content), and ChatGPT's own `openai/widgetCSP` (`resource_domains`, `connect_domains`)
  beside it, the same origins, still no connection.
- The views are served at a new address, `ui://openstay/<view>-v2.html`: a host caches a template by its address, and one cached
  before the policy was right would keep it. A view's address changes again whenever what a cached copy holds would be wrong.
- The first photos of a gallery and the first covers of a search load at once (`loading="eager"`): a lazy image in a frame the
  host sizes after it renders may never be asked for.
- In ChatGPT, the connection is refreshed after a deployment (`plugins/openstay/README.md`) so that it reads the new addresses.

## Amendment: a photo is shown whole, and the views' third version (9 December 2026)

- Reported: a portrait photo in the preview showed its ceiling and lost its room, cropped to the 3:2 frame from its middle.
  The gallery's photo is now shown whole: one of another shape than the frame (more than about 12% away from 3:2: a portrait,
  a panorama) stands on a blurred copy of itself, as galleries show them; one close to the frame's shape fills it. Nothing the
  host framed is cut. A thumbnail and a search card still fill their frame, cropped from the photo's lower part (`object-position:
  50% 65%`), where a room's subject usually stands.
- The views are served at `ui://openstay/<view>-v3.html`, since a copy cached at v2 would keep cropping. A focal point the
  host chooses is the later step if a crop still cuts what matters.

## Amendment: a view's request in the conversation, as each host takes it, and the views' fourth version (9 December 2026)

- Reported: **Demander un devis** in the availability calendar did nothing. The view sent `ui/message` with its content as one
  block, `{ type: 'text', text }`, as the prose example of the extension shows it; the extension's types, which hosts check, make
  it a list of blocks (`ContentBlock[]`), and a host that checks them refused the request. The request is now
  `{ role: 'user', content: [{ type: 'text', text }] }`, and a result that says `isError` is a refusal, as a JSON-RPC error is.
- Where ChatGPT hosts a view, it gives the frame its own bridge, `window.openai`, and documents `sendFollowUpMessage({ prompt })`
  as the way a view posts a message in the conversation; the view uses it when it is there, and `ui/message` otherwise. The same
  text is sent either way: the model asks for the quote, the booking or the preview, with the person's approvals (ADR 100).
- It holds for every button that asks in the conversation (`message` in `mcp-apps/shared/view.js`): a quote, a booking, paying,
  cancelling, accepting or declining a request, a preview, adding photos, publishing. The suite's host refuses a content that is
  not a list, as a checking host does, and a case runs the view under ChatGPT's bridge.
- The views are served at `ui://openstay/<view>-v4.html`, since a copy cached at v3 would keep the request a host refuses.

## Amendment: each tool that reads what a view shows names the view (9 December 2026)

In ChatGPT the views were seldom shown. The model chose the tool that reads (`search_accommodations`, `check_availability`,
`get_quote`, …), which keeps no view, and the only text that sent it to the view's tool was the last paragraph of the server's
instructions. A client cuts those instructions short, and ChatGPT chooses its tools mainly from their descriptions.

- **Each tool that reads what a view shows names that view's tool in its own description.** For example: « To show the person
  what a search finds, call show_search_results with the same criteria ». The pairs are search_accommodations →
  show_search_results, check_availability → show_availability, get_booking → show_booking, get_quote and
  create_booking_quote → show_quote, get_host_bookings → show_host_dashboard, and get_accommodation_details →
  show_listing_preview. The photo tools (add, upload, remove, reorder) name show_listing_photos. A test holds each pair.
- **The instructions say it near their start**, where a client that cuts them still keeps it: where the client renders views,
  what the person asks to see is shown with the `show_` tool, and the other tools are for what the model reads and chains.
- The tool that reads keeps no view: the decision above stands. Nothing changes in the views or their URIs.
