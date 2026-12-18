# 181. Each context names its own commands and facts, and the application refuses two alike

Date: 2026-12-18. **Accepted**, by the maintainer, who asked for a guard against two commands of the same name after the
Trips context's first version broke the removal of an organisation's member.

## Context

One bus carries every context's commands and facts, and routes each by its name (the name of its class). ARCH-ONE-HANDLER says a
command has one handler, and the conventions check holds it within a module; nothing held it across modules. The Trips context
named its command to remove a member of a trip `RemoveMember` and its fact `MemberRemoved`, the names the Accounts context already
gave to removing a member of an organisation. Every check passed; on the bus, the trip's handler answered the organisation's
command, and the removal of an organisation's member ended in an error. Only an end-to-end test of the collaborators, in another
context, showed it.

## Decision

- **A name on the bus belongs to one context.** A command, a query or a domain event a context declares has a name no other
  context declares; when two contexts speak of the same thing in their own words, the name says whose it is (`RemoveTripMember`,
  `TripMemberRemoved`). The integration events are shared by construction and are not concerned.
- **The application refuses to start** with a module whose command or domain event has the name of one another registered
  module lists, and with the same module registered twice (`Application.registerModule`). It is a programming error: it throws,
  naming both modules, before anything is served.
- **A test reads the contexts' tree** (`src/Bootstrap/messageNames.spec.ts`) and refuses any command, query or domain event
  class declared twice, including a fact no handler subscribes to yet, which the start cannot see.

## Consequences

- The collision is refused by the unit tests and at start, not found later by a test of another context.
- The guard lives in this application; the reference's conventions check, which holds ARCH-ONE-HANDLER within a module, could
  hold it across modules too. That is a change to clean-ddd, not made here.
