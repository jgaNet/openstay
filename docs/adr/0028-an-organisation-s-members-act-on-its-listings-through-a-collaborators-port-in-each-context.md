# 28. An organisation's members are held in Accounts; Listings and Booking ask what a member may do through a Collaborators port they own

## Context

Feature 24 (`conventions/storms/collaborators.yaml`) lets an organisation's owner bring in accounts as `manager` or `viewer`, and remove
them. A manager acts on the organisation's listings as their host would; a viewer reads what a manager reads and changes nothing. The
storm decided three hot spots: who decides who may act (Listings for a listing, Booking for its bookings, each through a port it owns,
named Collaborators, answered over Accounts' read model); permissions are read when a command or query runs, never cached; and adding an
existing member again changes their permission (`MemberPermissionChanged`) instead of adding them twice.

The storm declares the link Accounts → Booking as an owned port carrying `Collaborators`, and ListingTerms carries the listing's
organisation. Accounts → Listings already carries `Collaborators` (ADR 27), for the owner's check of a move.

## Decision

- **Members are an Accounts aggregate's.** `Organisation` holds its members: an account id and a permission (`manager` or `viewer`).
  `AddMember` is one command for both a new member and a change of permission: a new account is recorded with `MemberAdded`, a member
  whose permission changes with `MemberPermissionChanged`, and the same permission again records nothing. `RemoveMember` records
  `MemberRemoved`. Only the owner may do either. The owner is no member and cannot be added (`OwnerCannotBeMember`). The account is
  found by its email through `IAccounts`; an email no account has is refused. An organisation saves with an optimistic version check
  like a listing (CONC-OPTIMISTIC), so two concurrent changes do not overwrite each other.
- **Accounts answers membership through `IOrganisationMemberships`**, a port in its Domain: the permission an account holds as a member
  of an organisation (or none), and the organisations an account is a member of. The owner is not answered there: an owner's rights are
  `IOrganisationOwners`, as before. The owner gets no authority over the listings of its organisation that another host holds; the
  manager and the viewer are the members' rights, and the storm does not give the owner more.
- **Listings asks through `ICollaborators`, which it owns**, extended with `permissionIn` and `organisationsOfMember`. The adapter
  `AccountsCollaborators` answers from both Accounts ports. Every permission is read in the handler when the command or query runs.
- **A listing's behaviours take `actsForHost`.** The caller of a listing command is the host, or a manager of the organisation the
  listing is in, which the handler reads through `ICollaborators` and passes as a plain value. The aggregate checks it with the host:
  a manager acts only where the listing is in an organisation (`actsForHost && organisationId !== null`). The defaults keep the host-only
  behaviour for the listing routes that stay the host's (`/hosts/me/...`), and `moveToOrganisation` stays the host's alone. The events
  record the listing and its host, as before.
- **A viewer reads.** `isSeenBy` takes whether the viewer is a member, so a draft in an organisation is seen by its members. A viewer's
  command is refused with `NotTheHost` by the aggregate: the check is one place.
- **`GET /v1/listings/mine` also lists the listings of the organisations the account is a member of**, whatever its permission,
  alongside its own; `/hosts/me/...` stays the host's.
- **Booking asks through its own `ICollaborators`**, answered by an adapter over Accounts' `IOrganisationMemberships`, the new relationship
  Accounts → Booking of the context map. Booking reads a listing's organisation from ListingTerms (`organisationId`), which the Listings
  adapter carries from its terms, and asks the port with it. The bookings' decisions (accept, decline, cancel as host), the calendar
  (block, unblock), the calendar read, the bookings of a listing, a booking's read and its history take `actsForHost` or a membership.
  A member quotes and books as a traveller does; nothing changes there.
- **`GET /v1/organisations/{id}` answers its owner and its members**, with `members: [{ accountId, email, role }]`. A stranger is not found.

## Consequences

- Listings and Booking are now in the same position towards Accounts: each asks in its own words, through a port it owns, and neither
  reads Accounts' tables. Accounts reads nothing of either.
- Permissions are read on every command and query: a member removed or a manager made viewer loses what they lost at once.
- The aggregates gain one parameter each: `actsForHost` defaults to `false`, so no caller that is the host's own changes.
- `GetBooking`'s contact for the other party is the traveller's when a member reads it, as it is for a host.

## When to revisit

When an owner must act on the listings in its organisation without hosting them, the owner's rights become a permission of the port,
and this decision is revisited with the product's owner. When a permission beyond manager and viewer is needed, the parse of `role` and
`actsForHost` are the places to extend. When membership must be read in the same request as a booking's decision for many listings at once,
the port gets a batch answer.
