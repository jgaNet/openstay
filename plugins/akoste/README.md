# The plugin package (ADR 114)

What a directory of plugins — OpenAI's, shared by ChatGPT and Codex — installs: this folder, zipped. It holds no code:
the server is `/mcp` (ADR 105), reached at the URL `mcp.json` names; the package says what the directory cannot read from
the server — the listing, the skills, the review cases, which scopes the link asks for — and nothing the server says
already (the tools, their schemas, who may call them: ADR 113).

```
plugin.json      the portable manifest (Agent Plugins 1.0.0) and, under extensions.com.openai, the listing, the onboarding
                 skill, the five positive and three negative review cases, the commerce statement, the release notes
mcp.json         the one MCP server: Streamable HTTP, mixed access (public tools anonymous, the rest under OAuth), the
                 client identified by its metadata document (CIMD), and the scopes asked at the link (ADR 113)
skills/          one SKILL.md per workflow: get-started (onboarding), find-a-stay, book-a-stay, book-a-venue,
                 book-hotel-rooms, free-stay, talk-to-the-host, the-stay, passport, explore-experiences, list-a-home,
                 host-pricing, host-bookings, host-money, hotels-and-channels, organise-an-experience, and moderation
                 for the administrators
assets/          the icon and the logo (square SVG)
mcp_config.json  the same server for Antigravity (Google's agent, which replaced Gemini CLI): Streamable HTTP at `serverUrl`,
                 the client identified by Antigravity's metadata document (CIMD) or registered dynamically, no scope listed
tools.json       the published contract: the server's instructions and every tool as the directory's scan reads it
                 (schemas, annotations, _meta), written by `yarn plugin:catalogue --write`, never by hand
```

`tools.json` is what the directory stores at the scan and re-reads daily: a tool whose definition changed is held until
it passes again, a tool removed goes at once, a tool added is reviewed on its own. The file makes that change visible
where it is decided, in a pull request: a diff on it is a change to the published contract. `yarn plugin:catalogue`
says whether it is the catalogue, and the check below holds it. `yarn plugin:zip` writes `plugins/akoste.zip`, the
archive the portal takes.

`src/Bootstrap/Mcp/plugin.spec.ts` holds the package to the catalogue: every tool a skill or a review case names exists,
every engaging one is named with `request_approval`, the limits of the listing hold, the scopes at the link are the five
`:read` (ADR 116: asking for an approval needs the operation's own `:write`), the skills name no provider and carry no secret. `.agents/plugins/marketplace.json` at the
root lists the package for a local test in the ChatGPT desktop application.

## Before uploading

The package carries placeholders that only the publisher can fill; the upload's checks refuse a URL that does not resolve
or does not identify the publisher:

- `mcp.json` → `url`: the production endpoint, `https://<host>/mcp`. The origin cannot change once published (a new
  origin is a new plugin); the path can.
- `plugin.json` → `websiteURL`, `supportURL`, `privacyPolicyURL`, `termsOfServiceURL`: public HTTPS pages, served from
  `site/` (`/support/`, `/privacy/`, `/terms/`, in French and under `/en/`); the publisher is Exostic and the support address
  akoste@exostic.com, and `/terms/` shows the version in force (`GET /v1/terms`). The privacy policy must name the categories of personal data the tools return (an account's email, a booking's dates and amounts,
  the other party's contact once a booking is confirmed, a host's IBAN read back to the host), why, to whom, for how long.
- `developerName` and `author`: the name verified on the platform (individual or business); the directory shows the
  verified identity, not this field.
- `review.demo_recording_url`: a recording of the five positive cases, reachable by the reviewers.
- `assets/`: the brand's icon and logo in place of the placeholder mark.
- `publication.countries`: add the allowlist, or leave it out for no restriction.

## Testing it

1. Serve the application with `AUTH0_DOMAIN`, `MCP_RESOURCE` and `WEB_ORIGINS` set, on a public HTTPS host (or a tunnel
   for a test), and check the catalogue with the inspector: `npx @modelcontextprotocol/inspector@latest`.
2. In ChatGPT, **Plugins → Add custom MCP server**, the `/mcp` URL, OAuth; the sign-in is Auth0's, the consent lists the
   scopes `defaultScopes` asks for. **Create as a plugin**, then run the review cases of `plugin.json` as prompts.
3. For the whole package, add this repository's marketplace (`.agents/plugins/marketplace.json`) in the ChatGPT desktop
   application, install `akoste` from it, and run the cases again: the skills must pick the tools the cases name.

## Submitting it

The whole procedure, the review data and the reviewer details to paste: [`../REVIEWING.md`](../REVIEWING.md).

1. Verify the identity on the platform, hold the `api.apps.write` permission, use a project with global data residency.
2. `yarn plugin:zip` (the folder as the archive's single top-level directory), and upload `plugins/akoste.zip` at the
   plugin submission portal as a plugin **With MCP**.
3. Connect the server: the portal hands a token to serve at `/.well-known/openai-apps-challenge` — set
   `OPENAI_APPS_CHALLENGE` to it and redeploy (ADR 113) — then scans the tools and shows the annotations the server
   advertises.
4. Enter the reviewers' credentials in the portal, never in the package: a demo account with sample data (a traveller
   with a booking, a host with a listing, a request and a payment), no second factor, no code by email.
5. Submit; fix what the scan finds on the server (the tool is held, not the plugin) or in the package (a new zip).

After publication the directory re-reads the server daily: a tool's description that changes is held until it passes
again, a tool removed goes at once, a tool added is reviewed on its own. A change to the listing or the skills is a new
zip and a new version.

## After a deployment (ADR 134)

ChatGPT keeps its own copy of the tools: a tool the server adds or changes is not seen until that copy is renewed.

1. Check what the server publishes, as ChatGPT reads it:

   ```bash
   yarn plugin:discover https://api.akoste.exostic.com/mcp
   ```

   It must end with `the server publishes this contract`. Otherwise it names the tool missing, in another form, or with a
   file OpenAI's scan would refuse (`openai/fileParams`: the four properties, `download_url` and `file_id` required).
2. Renew ChatGPT's copy. For a connection added in developer mode: open it at [ChatGPT Plugins](https://chatgpt.com/plugins),
   select **Refresh**, check that the tools listed changed (for the photos: `upload_listing_photos`, and `add_listing_photo`
   taking a file), then start a **new conversation**: one already open keeps the tools it began with. For the published
   plugin: the directory reviews a changed or added tool on its own (continuous review); until it passes, users keep the
   version reviewed last.
3. Prove it in a real conversation, as a host with a draft listing: attach two or three photos (JPEG, PNG or WebP) and ask
   « Ajoute ces photos à mon annonce Akoste ». ChatGPT must call `upload_listing_photos` with the files and answer the
   photos kept, without a link to another page; the listing's page then shows them. Attach a GIF and a file past 10 MB in
   another message: each must be answered by its rule (`UnsupportedPhotoType`, `InvalidPhotoSize`), the others added.

## The listing preview, a view (ADR 135)

`show_listing_preview`, `show_listing_photos`, `show_search_results`, `show_quote`, `show_booking`, `show_availability`, `show_host_dashboard`, `show_traveller_dashboard`, `show_experiences`, `show_experience`, `manage_listing_photos` and `edit_listing` are rendered by a host that renders MCP Apps views (ChatGPT, and any host that implements the
extension) as a card with the listing's photos in a gallery; a host that renders none reads the same answer as text. The view
is the resource `ui://akoste/listing-preview-v5.html` (`text/html;profile=mcp-app`), one HTML file in `mcp-apps/`, whose
frame may load images from the photos' origin only and connect nowhere.

1. With the MCP Inspector (`npx @modelcontextprotocol/inspector`), connected to `https://api.akoste.exostic.com/mcp`:
   **Resources** lists the view, **Read** answers its HTML with `_meta.ui.csp.resourceDomains` naming the bucket's origin;
   **Tools** shows `show_listing_preview` and `show_listing_photos` with `_meta.ui.resourceUri`; calling it for a published listing answers it without
   `arrivalInstructions`. The Inspector's **Apps** tab, where the installed version has one, renders the view.
2. In ChatGPT, after the refresh above, on the desktop and on a phone: « Montre-moi l'aperçu de mon annonce ». The card shows
   the photos (swipe or arrows), the description, prices, amenities and rules, in ChatGPT's theme; a draft says it is not
   published. « Montre-moi les photos de mon annonce » shows the gallery (`show_listing_photos`): the cover first, each photo
   opened on a tap, **Plein écran** where ChatGPT offers it. Add, remove or reorder a photo in the same conversation: ChatGPT
   shows the gallery again, or **Actualiser** in the card shows the photos as they are and says what changed.
3. « Trouve-moi un logement à La Rochelle du 1er au 8 juillet pour 4 » shows the results as cards (`show_search_results`):
   cover, place, capacity, rating, price a night. **Voir l'aperçu** on a card sends the request in the conversation, and
   ChatGPT shows that listing's preview; **Relancer la recherche** runs the same search again.
4. Signed in as a traveller: « Fais-moi un devis pour … » then « Montre-moi le devis » shows the summary (`show_quote`): the
   lines, the total, until when the price holds. **Réserver ce séjour** sends the request in the conversation, and ChatGPT
   hands the approval page: nothing is booked from the card. « Montre-moi ma réservation » (`show_booking`) shows its status,
   its payment and what cancelling now would refund; **Payer** and **Annuler** go through the approval page the same way.
5. « Montre-moi les disponibilités de cette annonce en juillet » shows the calendar (`show_availability`): free, taken and
   blocked nights; **Mois suivant** reads August; picking an arrival and a departure, then **Demander un devis pour ces
   dates**, sends the request, and ChatGPT asks for the quote.
6. Signed in as a host: « Où en sont mes réservations cette semaine ? » shows the dashboard (`show_host_dashboard`): the
   requests waiting, arrivals, departures, payments due, and each listing's occupancy. **Accepter** sends the request, and
   ChatGPT hands the approval page; **Période suivante** reads the next week.
   Signed in as a traveller: « Où en sont mes voyages ? » shows the traveller's dashboard (`show_traveller_dashboard`): the
   next stay, what is to do (a payment due, an arrival to confirm, a request waiting), the stays to come, the favourites and
   the past trips. **Payer** or **Confirmer mon arrivée** sends the request, and ChatGPT hands the approval page.
7. « Je veux réorganiser les photos de mon annonce » shows the photo manager (`manage_listing_photos`): **Après** on the
   cover moves it, and the order is saved at once (ChatGPT may ask to confirm the tool call); **Retirer** asks a second
   time before removing; **Ajouter des photos** asks ChatGPT, which takes the files or gives an upload link.
8. « Je veux modifier mon annonce » shows the editor (`edit_listing`): change the price a night and **Enregistrer** in that
   form saves it (`describe_listing`), and the form shows what was saved; the same for the length of stay, the house rules
   and the amenities. A value the listing refuses is shown in its form by name. **Demander la publication**, on a draft,
   sends the request: ChatGPT shows the checklist and the preview, and publishing runs on the approval page.
9. « Que faire autour de Marseille ce week-end ? » shows the experiences found as cards (`show_experiences`): cover or a
   neutral placeholder, categories, city, distance, indicative price or **Gratuit**, how it is attended and scheduled
   (« Sans horaires : à toute date » for a viewpoint). **Voir l'expérience** sends the request, and ChatGPT shows it
   (`show_experience`): photos, description, hours, best times with the crowd expected, next dates (a cancelled one
   marked); **Ouvrir la page de réservation**, on an external one, asks ChatGPT to open the organiser's page outside the
   card. Signed in as an organiser with a draft: « Montre-moi mon expérience » shows it with its status and what
   publishing would still refuse; ChatGPT asks for the approval only after the organiser says it is right.

## Antigravity

The same folder is an Antigravity plugin: Antigravity reads `plugin.json` (the fields it knows: `name`, `description`,
`version`, `author`, `homepage`, `repository`, `license`, `keywords`, `extensions`), the `skills/` as they are, and
`mcp_config.json` for the server. Its sign-in needs nothing more: Auth0 advertises `client_id_metadata_document_supported`
and a `registration_endpoint`, and Antigravity uses one or the other.

Installing from a GitHub address takes a repository's root, so for a test the folder is installed by its path, from a
clone of this repository:

```bash
agy plugin validate --strict plugins/akoste
agy plugin install ./plugins/akoste
```

then `/mcp` in the CLI, the server marked `[Auth Needed]`, **Authenticate**, and the review cases of `plugin.json` as
prompts. A public install goes through Antigravity's partner marketplace, or a repository of its own whose root is this
folder.
