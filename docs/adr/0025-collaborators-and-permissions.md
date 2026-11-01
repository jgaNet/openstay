# 25. Collaborators and permissions: Accounts keeps the members, Listings and Booking each ask through their own port

## Context

Feature 24 (`conventions/storms/collaborators.yaml`) lets an organisation's owner bring in collaborators: a `manager`, who
may do on the organisation's listings everything their host may do, and a `viewer`, who may read what a manager reads and
change nothing. A member removed, or a manager made viewer, loses what they lost at once. A listing in no organisation
stays its host's alone, and a member gains nothing over another organisation.

ADR 0024 kept the organisation as a set of facts about its owner only, and named the moment it would change: when an
organisation has members who may act on its listings, the ownership port answers more than the owner. That moment is
this feature. The storm decided three hot spots before the run: who decides who may act (each context through a port it
owns, answered over Accounts' read model, with the listing's organisation carried in its terms); that every permission is
read when the command or the query runs and never cached; and that adding an account that is already a member changes its
permission, through one command, rather than adding it twice.

## Decision

- **Members are Accounts' fact, in the `Organisation` aggregate.** The owner brings an account in, by its email, as a
  `manager` or a `viewer` (`AddMember`), and removes it (`RemoveMember`). The aggregate refuses a change that is not the
  owner's (`NotTheOwnerOfOrganisation`) and refuses the owner as a member (`OwnerIsNoMember`); it records `MemberAdded`,
  `MemberPermissionChanged` (an account already in changes its permission, and is not held twice) or `MemberRemoved`. No
  new context is needed: a member and a permission are terms the Accounts context already speaks (`Member`, `Permission`
  in `conventions/domain.yaml`).
- **The permission is a fact of the organisation, not a role of the account.** `manager` and `viewer` are the only values;
  the domain refuses any other word (`UnknownPermission`). An account keeps its roles (traveller, host) whatever its
  permission in an organisation.
- **Listings asks through `Collaborators`, a port it owns.** `ICollaborators` answers the owner (`ownsOrganisation`, for
  the move), the access an account holds in an organisation (`accessIn`) and the organisations an account belongs to
  (`organisationsOf`). Its adapter, `AccountsCollaborators`, sits in Listings' Infrastructure and answers over Accounts'
  read model (`IOrganisationOwners`, `IOrganisationMembers`). The Accounts → Listings link carries `Collaborators`.
- **Booking asks through its own `Collaborators` port** (`accessIn`, `organisationsOf`), answered by its own adapter over
  the same read model. The Accounts → Booking link, already declared for travellers and contact details, now carries
  `Collaborators` as well. Booking never imports Listings' application, and Listings never imports Booking.
- **A listing's terms carry its organisation.** `ListingTerms` in Booking, and the listing's terms in Listings' read side,
  state the organisation a listing belongs to, so Booking reads a booking's organisation as Listings states it, when a
  command runs.
- **Every permission is read when a command or a query runs.** Loading a listing for a command asks `accessIn` for the
  caller in the listing's organisation, and the aggregate decides (`Listing.authorize(callerId, access)`); a booking's
  decision reads the listing's organisation and the caller's access in it, and a read reads the caller's memberships
  (`organisationsOf`) before the read side answers. Nothing is cached, so a removed member loses access on the next
  request.
- **Visibility is one rule with one more fact.** `seenBy` answers a published listing for anyone; a draft, a suspended or
  an archived one for its host and for the members of its organisation, whatever their permission; anyone else does not
  see it. The read side receives the caller's memberships as a `Viewer`, so it does not reach into Accounts' tables.
- **Who may do what.** A manager changes a listing, its calendar, its prices, its bookings and their history, and the
  traveller's contact, as its host does; a viewer reads them and changes nothing. Only the host of a listing moves it into
  an organisation: a manager may change the listing but not move it. Only the owner of an organisation brings members in
  and removes them; a member who is not the owner is refused as not the owner, and anyone who neither owns nor belongs to
  the organisation is told it does not exist.
- **The host's own routes stay the host's.** `/hosts/me/…` covers the listings the caller hosts, as before.
  `GET /v1/listings/mine` lists the caller's own listings and the listings of each organisation the caller belongs to.
- **Answers.** `AddMember` and `RemoveMember` answer `204` on success, like the listing commands; `GET /organisations/{id}`
  answers the owner and each member with `members: [{ accountId, email, role }]`.

## Consequences

- A listing's organisation is read at decision time, so a listing moved into an organisation later is decided by its
  managers from then on, and an earlier booking follows the listing's current organisation.
- Each command or query that concerns an organisation's listing asks Accounts once more than it did (for the caller's
  access, or for the caller's memberships). The read is an indexed lookup on the same database, and the owner accepted it
  for the sake of never serving a stale permission.
- An account brought in is an existing account, found by its email; an unknown email is refused, and nothing is sent to
  the account. Invitations, billing and acceptance are not in this feature.
- The owner of an organisation who is a host of a listing in it remains that listing's host; a manager acts on it, and the
  owner's own rights on it are the host's, as before.

## When to revisit

When members must accept an invitation, when an organisation needs more than two permissions, or when an organisation
grows billing: any of these makes the organisation a context of its own, and the decision here is the place to say so.
