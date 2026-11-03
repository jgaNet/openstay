# 50. The traveller export: Accounts asks each context through a port, and the root composes the adapters

## Context

Feature 49 (`conventions/storms/traveller-export.yaml`) lets a signed-in traveller ask for everything OpenStay holds about
them: their account without its password, their bookings with their history and conditions, their quotes, their holds, their
favourites and their receipts, and nothing about anyone else. The storm decided its one hot spot before the run: Accounts
assembles it, through ports it owns, over the read models of Booking, Listings and Payments. The three links that carry it
(Booking, Listings and Payments each answering an Accounts port) were declared `planned` in `conventions/domain.yaml`
before this code existed; this feature carries them and clears the flag.

No context is new, and the one relationship direction that was missing is now declared and carried.

## Decision

- **`ExportMyData`, a query of Accounts, at `GET /accounts/me/export`.** A signed-in account asks for itself; the caller's id is
  the only one any port is asked for, and an anonymous call is a 401. The account comes from Accounts' own read model, without
  its password. It answers `200 { account, bookings, quotes, holds, favourites, receipts }` (`TravellerExportResSchema`).
- **Three ports Accounts owns, one per answering context.** `ITravellerBookings` (bookings, quotes and holds, the contract
  `TravellerBookings`), `ITravellerFavourites` (`TravellerFavourites`) and `ITravellerReceipts` (`TravellerReceipts`). They live
  in Accounts' Application, and speak Accounts' words in `ReadModel/TravellerExport.ts`: no Booking, Listings or Payments type
  reaches Accounts' Application layer.
- **Each answering context declares a read port in its own Domain, as the existing read ports are declared** (Listings'
  `IListingHostQueries`, Payments' `IPaymentQueries`): `ITravellerBookingQueries` in `Booking/Domain/Booking/Ports`,
  `ITravellerFavouriteQueries` in `Listings/Domain/Favourites/Ports`, `ITravellerReceiptQueries` in `Payments/Domain/Receipt/Ports`.
  Accounts' Infrastructure may import another context's Domain and nothing further out, so the port the adapter reads has to be
  there. Each holds record types of its own context, and no view of its Application layer.
- **Each adapter sits in Accounts' Infrastructure and copies the record into Accounts' words.** `BookingTravellerBookings`,
  `ListingsTravellerFavourites`, `PaymentsTravellerReceipts`: field by field, so the export's shape is Accounts' own. The link
  Booking → Accounts is carried by the file that imports Booking's Domain and implements `ITravellerBookings`, and the same for
  the other two (the check reads the links from there).
- **Booking answers from its own read side.** `TravellerBookingExports` (Booking's Infrastructure) gives each booking the view
  a traveller already reads (`forTraveller`), with its history (`findHistory`) and its conditions (`findConditions`), and the
  traveller's quotes (`forTraveller`) and holds (`mine`). The contact of the host and the payment are not in the export: the
  single booking still shows them, and the export does not copy them.
- **The adapters are composed at the composition root, not in Accounts' wiring.** `src/Bootstrap/Fastify/travellerExport.ts`
  builds the three adapters over the Postgres read sides, and Accounts' wiring (`module.local.ts`) imports them from there.
  The reason is the module graph. Booking, Listings and Payments already import Accounts' wiring for the instances they ask
  Accounts for (`accountRoles`, `organisationMembers`, `accountAdministrators`). If Accounts' wiring imported their wiring for
  the instances the export asks them for, each would import the other: the module graph would evaluate one of them while the
  other's top-level constants are still uninitialised, and fail with a reference error at start-up. The composition root imports
  no wiring file, so the graph stays acyclic, and the links are still carried by Accounts' own Infrastructure. ADR 0024 closed
  the same cycle for the listings an organisation holds, by an integration event instead.

## Consequences

- A traveller's export reads its bookings one by one: the history and the conditions of each booking are one query each. For
  one traveller's bookings that is a few dozen reads, and the export is asked for rarely; it can be made one query when it is
  measured to matter.
- The export shows a booking as the traveller's own record. It has no host contact and no payment; a traveller who wants the
  host's email or the payment of a booking reads `GET /bookings/:id`, where the rules for them already are. If the product wants
  them in the export, the change is in `TravellerBookingExports` and its record, with the same rule as the single booking.
- The bootstrap is now a second place where a cross-context adapter is composed. The rule it follows is the one ADR 0024 gave
  for the wiring: a context asks another through a port it owns, answered by an adapter over the other's read side, and where
  the two contexts would otherwise import each other's wiring, the adapter is composed at the root instead.
- Accounts now asks Booking, Listings and Payments through ports, and their links are carried in code and declared in the
  context map as `owned-port`; the three `planned` flags on them are cleared, and the two `planned` integration events of feature
  50 (a closed account) remain planned.
