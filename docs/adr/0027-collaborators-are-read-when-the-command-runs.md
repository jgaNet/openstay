# 27. Members of an organisation are Accounts' facts, and what they may do on a listing is read when the command runs

## Context

Request 24 (collaborators, `conventions/storms/collaborators.yaml`) lets the owner of an organisation bring accounts into it
as managers or viewers, change their role by adding them again, and remove them. A manager acts on the organisation's
listings as their host does; a viewer reads what a manager reads and changes nothing. A member removed, or made a viewer,
loses what it lost at once. The storm decided that Listings decides for a listing and Booking for its bookings, each
through a port it owns (Collaborators), answered over Accounts' read model; that a permission is read when the command or
the query runs, never cached; and that `ListingTerms` carries the listing's organisation.

Three things the storm did not name had to be decided in the code. A listing and a booking belong to a host, and a manager
acts for the host only through the organisation the listing is in, so the caller of a command is no longer only its
account: it is the account, and whether the account manages the listing's organisation. Booking's aggregates checked only
`hostId`, and `ListingCalendar` and `Booking` took a bare identity. And `GET /v1/listings/mine` must list the listings of
the organisations the account is a member of, which is a question Listings asks Accounts.

## Decision

- **Members live in Accounts, with their organisation.** `Organisation` (Accounts' Domain) holds its members, each an
  account and a `Permission` (`manager` or `viewer`, `conventions/domain.yaml`). Only the owner brings a member in, changes its
  permission and removes it (`NotTheOwner`); the owner is no member (`OwnerCannotBeMember`); a permission other than the two
  is refused (`InvalidPermission`), and an email no account has is refused (`NoAccountWithEmail`). Adding a member again
  changes its permission (`MemberPermissionChanged`) and adds nothing twice; the same permission records nothing. A removal of
  a non-member is refused (`NotAMember`). The events are `MemberAdded`, `MemberPermissionChanged` and `MemberRemoved`, recorded
  by the aggregate and made durable with the organisation in the outbox (ADR 11). The members are saved in the same
  transaction as the organisation, after its version check, so a conflicting save writes no member.
- **A caller of a listing command is an account and whether it manages the organisation.** `ListingCaller` is in the shared
  kernel (`src/SharedKernel/Domain/ListingCaller.ts`): the account, and `managesOrganisation`, which is true for the owner
  and for a manager of the organisation the listing is in. Every context that decides on a listing uses that one type, so it
  is the part of the model all of them agree on. The aggregates take a `ListingCaller` where they took an `Id`:
  `Listing` for the listing's changes (a host or a manager of its organisation may; anyone else is `NotYourListing`),
  `ListingCalendar` for the calendar (`NotTheListingHost` as before), and `Booking` for accepting, declining and cancelling
  (a traveller decides nothing on its own booking). The handler builds the caller from the answer of Collaborators, read when
  the command runs, and passes it in; the aggregate validates the rule and decides.
- **Moving a listing stays its host's, and the move's owner check stays the owner's.** `Listing.moveToOrganisation` still
  takes the host alone, and a move into an organisation is answered only to the organisation's owner (`permissionIn` is
  `owner`), so a manager may not move a listing into an organisation nor out of another.
- **Listings and Booking each own a Collaborators port.** Listings' port (`ICollaborators`) answers `permissionIn(account,
  organisation)` (`owner`, `manager`, `viewer` or none) and `organisationIdsWhereMember(account)`. Booking's answers
  `permissionIn`. Each adapter reads Accounts' read model (`IOrganisationQueries`): `AccountsCollaborators` in Listings' and in
  Booking's Infrastructure. The link Accounts → Listings already carried `Collaborators`; the link Accounts → Booking now
  carries it too, as the storm declared, and both are declared in the context map.
- **A listing's reads follow the same rule.** `GET /listings/{id}` and the nightly prices show a draft or a suspended listing
  to its host and to the members of its organisation (`canBeSeenBy` takes whether the caller is a member); a published one is
  seen by anyone, as before. `GET /listings/mine` lists the host's listings and the listings of the organisations the account
  is a member of, each once (`findByHostOrOrganisations`). Booking's calendar, bookings, booking and booking history are read
  by the host, the traveller where the booking is theirs, and the members of the listing's organisation.
- **`ListingTerms` carries the listing's organisation.** Booking reads a booking's listing through `IListingTerms`, and the
  listing's `organisationId` is in it, so Booking can ask Collaborators for the organisation of any booking it reads or
  decides (T3 of the storm).
- **Every permission is read when the command or the query runs.** Nothing is cached: a member removed, or made a viewer, is
  refused by the next command, and a read after the removal is refused the same way.

## Consequences

- The aggregates' signatures change: a listing command, a calendar command and a booking's host decisions take a
  `ListingCaller`, and the shared kernel holds its type. A change to what a caller is changes the shared kernel, which is
  decided here and in ADR 26 before it.
- An organisation's read model (`OrganisationView`) carries its members with their emails, and the organisation's owner and
  members read it; a stranger is answered as if it did not exist. The contract to keep stable is `MemberView` and
  `OrganisationView.members`.
- A booking's history (`findHistory`) does not carry its listing, so the history's handler reads the booking's listing
  through the view, one read more. The cost is accepted; the history is not on a hot path.
- Listings' `organisationIdsWhereMember` and `permissionIn` are called once per listing command, and once per listing
  read by a non-host. They are cheap reads over one database; a very large number of members is not expected for a pilot.

## When to revisit

When a member may be a member of several organisations with different rights for each listing, the permission moves from
the organisation to the listing and `ListingCaller` carries the listing's permission rather than a flag. When an owner may
hand the organisation over, the owner is no longer the account the organisation was created by and `OwnerCannotBeMember`
and `permissionIn('owner')` are reconsidered. When a member must receive an invitation rather than being added by its
email, the members are a context of their own (ADR 26 names the point).
