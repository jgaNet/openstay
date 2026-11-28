# 54. Conversations are a new context, Messaging, that asks Listings and Booking through ports it owns

## Context

Request 51 (`conventions/storms/conversations.yaml`) lets a traveller write to the host of a listing, before any booking or about
one, and lets only the people concerned read it. The storm decided on 2026-11-10 where it lives: a conversation exists before any
booking, so it is not Booking's, and it is not Listings' either, since a listing does not change when someone writes to its host.
It declared one new context, Messaging, and two relationships to it, Listings → Messaging (`ListingHosts`) and
Booking → Messaging (`TravellerBookings`), both owned ports.

## Decision

- **Messaging owns the `Conversation` aggregate.** One conversation per traveller and listing, holding the listing's id, the
  traveller's id, the booking it is about (or none) and its messages. A message is a text of 1 to 2,000 characters
  (`MessageText`), with its sender and when it was sent. `Conversation.start` records `ConversationStarted` and `MessageSent`;
  `send` records `MessageSent`. A refusal is a failed Result: `InvalidMessageText`, `CannotWriteToYourOwnListing`,
  `ViewersDoNotWrite`, `NotYourBooking`, and a not found for whoever is no party.
- **Messaging asks Listings who hosts a listing, through `IListingHosts`.** The port is Messaging's: the listing's host, whether it
  is published, and whether the caller owns or manages the organisation the listing is in, or only views it; the host of each
  listing named, and the listings an account hosts or reaches through an organisation. The adapter `ListingsHosts` in Messaging's
  Infrastructure answers it over Listings' read model and over Accounts' read model of the organisation (as Pricing's does, ADR 45).
  What an account is to an organisation is Accounts' fact, so the map also declares Accounts → Messaging (an owned port, the same
  `ListingHosts`): a third relationship the storm did not list, which the adapter's read of Accounts' read model makes necessary,
  as Accounts → Pricing is (ADR 45).
- **Messaging asks Booking which bookings a traveller has of a listing, through `ITravellerBookings`.** The answer is their ids,
  whatever their status. A traveller with one may write to the host of a listing that is no longer published; a booking named by
  `bookingId` must be among them, or the command is refused with `NotYourBooking`. The aggregate validates the list the port
  proposes.
- **One conversation under two servers is the store's key.** `conversations` has a unique key on (traveller, listing). A first
  save inserts `ON CONFLICT DO NOTHING`; the second writer's insert changes no row and is a `ConcurrencyConflictException`, so the
  base handler runs `StartConversation` again from a fresh read, finds the first writer's conversation and writes in it. Both
  answer the same id. Later writes are version-checked like every aggregate (CONC-OPTIMISTIC).
- **Who reads, who writes.** The traveller, the listing's host, and the organisation's owner and managers write; the
  organisation's viewers read only. A manager's message carries the manager's own id. To anyone else, a read answers 404 and a
  write ends in `NotFound`.
- **The list is read from the store by listing and by traveller.** `GET /conversations/mine` takes the conversations the caller
  started and those of the listings the port says they host or reach, the latest message first. `hostId` is asked of Listings
  when the answer is made, not copied: Messaging keeps no copy of who hosts a listing.
- **Routes** are mounted at the root, with their full paths (ADR 16). The context's tables are in the `messaging` schema.

## Consequences

- A host that changes a listing's organisation changes who reads the conversations about it at once; nothing is moved.
- A conversation stays when the traveller's booking is cancelled; `bookingId` is kept as it was named.
- Messages have no edit, no deletion and no read state; those are other features.
