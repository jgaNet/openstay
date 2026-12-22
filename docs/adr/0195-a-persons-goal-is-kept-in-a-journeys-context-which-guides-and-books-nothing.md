# 195. A person's goal is kept in a Journeys context, which guides and books nothing

> Superseded by [ADR 210](0210-journeys-is-not-built-the-benchmark-measured-no-saving.md): the benchmark measured no saving, and Journeys is not built.

Date: 2026-12-21. **Accepted**, by the maintainer, on the proposal for persistent intentions: « Je valide Journeys et guider sans
exécuter », then, for the points left open, « Oui, pars sur tes propositions ». Amends ADR 105 (what a journey needs across requests)
and ADR 171 (where an assistant's guidance comes from); keeps ADRs 100, 119 and 142 as they are.

## Context

An assistant books a place on Akoste in eight to twelve calls, and holds in its conversation what links them:

- the calls: search, details, availability, quote, approval asked, waited for, booking read, payment read, payment approved, payment started;
- what links them: the constraints the person gave, the listing chosen, the quote's id and digest, the approval's id.

ADR 105 made the server stateless because "what a journey needs across requests" is already in the domain: the quote, the hold, the
operation, the approval. That holds from the quote on, and not before it. The constraints and the choice are kept nowhere, so a new
conversation, another client or a lost context starts again. After the quote, the links between the things are not all in the domain
either:

- a booking does not keep the quote it was made from, and nothing finds a booking by its quote;
- no published fact names a quote, an approval or an operation, except OperationComplete;
- an approval's result (the booking it made) is read from the approval, and no fact says it was executed;
- a granted approval cannot be withdrawn, only refused before it is granted.

The one durable link a retry has today is BookStay's idempotency key, looked up by traveller (ADR 100). The baseline benchmark
(`docs/evaluations/agent-journeys/pilot-2026-12-21`) shows how little it is used:

- no assistant passed a key, in 24 bookings out of 24;
- after a timeout on the approval it had asked, the assistant asked a second one on the same quote. It read the second one's
  `NightsNotAvailable` as nights taken by someone else, told the person nothing was booked, and booked a second place. This happened
  in 2 runs of 3.

## Decision

- **A context, Journeys, in a new supporting subdomain, Guidance.**
  - Its aggregate, Journey, keeps one goal of one kind: BookAccommodation first, and a second kind only once the first is measured.
  - It holds its owner, its constraints at a revision, the listing chosen, and the references it noted: a quote, an approval, the
    booking key it proposed.
  - It is not named « Intent » or « Intention », which ApprovalIntention already means in the shared kernel.
- **It guides and books nothing.**
  - Journeys never runs another context's command, holds no effect journal and dispatches nothing. A context talks to another through
    integration events and ports over read models (CTX-CONTRACTS); a coordinator that commanded Booking and Payments from outside them
    would be the saga this guide avoids.
  - Its answer names the next step as an existing operation, by its public name and with its arguments filled in, as `nextSteps`
    names them today.
  - The assistant calls that operation as it does today, under the operation's own rules and its own approval, then notes on the
    journey the reference the operation answered.
- **What it notes is checked against the context that owns it.** Journeys asks through ports it owns, answered from the owners' read
  models:
  - JourneyStays (Booking): a quote of the caller by its id, and a booking of the caller by its idempotency key;
  - JourneyListings (Listings): whether a listing can be chosen;
  - JourneyApprovals (Accounts): an approval of the caller by its id, with its status and its result;
  - JourneyPayments (Payments): the payment of a booking.
- **Where it stands is read, not stored.**
  - The phase is derived at each reading from the references and the owners' facts. There is no second truth beside a booking, an
    approval or a payment, and nothing to reconcile.
  - A late answer of an earlier revision shows as earlier.
- **A booking is found again through what exists.**
  - The journey proposes BookStay's idempotency key, derived from its id and its revision, in the approval's arguments.
  - Booking's own lookup by traveller and key finds the booking; the approval's result finds it when the key was not used.
  - A booking is never guessed from dates or names.
- **Nothing it does engages the person.**
  - Abandoning or expiring a journey cancels nothing.
  - A booking already made changes only through ChangeBookingDates or CancelBooking, each on its own approval.
  - A change of constraints never re-uses an approval of an earlier revision.
- **The budget is the person's words, never the journey's reading.** A budget is kept with its amount, its currency and what it bounds
  (a night or the whole stay) only once the person has said which. Until then, the next step is to ask them, and the journey compares
  no price with it.
- **A journey left alone expires, and is kept for its history.**
  - A journey with no change for 7 days and no booking made expires: it shows as expired, proposes no next step, and cancels
    nothing.
  - An abandoned, expired or reached journey is kept 90 days, then erased; what it referenced stays with its owner.
- **Its tools need the scopes of what they lead to.** Reading a journey needs `booking:read`; starting, changing, choosing, noting and
  abandoning need `booking:write`. There is no `journey:*` scope: a journey reaches nothing that a delegation to book does not already
  reach (ADR 104).
- **Its tools are offered behind a switch** until the benchmark decides (ADR 196).

## Consequences

- The constraints and the choices survive the conversation; any client of the same account, under its own delegation (ADR 104),
  resumes the journey.
- The crash matrix of the proposal shrinks to what the owners already hold: a booking's key, an approval used once, a quote never
  changed, a provider's event applied once. Journeys has no ambiguous effect of its own.
- The assistant still makes the owners' calls itself. The saving is in choosing them and in not rebuilding state, and the benchmark
  measures it (arm B) against the baseline (arm A).
- Four relationships enter the context map (Booking, Listings, Accounts and Payments, each upstream of Journeys), `planned` until their
  code. ADR 105 is amended: what a journey needs across requests is in the domain, the person's goal included.
- « Journey » is also the name of the field `plan_trip` answers for a trip's route through its stages (ADR 191). That field stays as it
  is (API-ONE-SURFACE): the tools of this context are named for the journey (`start_booking_journey`, `get_journey`), and their
  descriptions say it is a person's goal, so that an assistant does not take one for the other.
- The same change brings the context map back to the code for approvals. When a person grants an approval, Accounts says ApprovalGranted,
  and Booking, Listings, Payments, Moderation and Messaging each run their own operation on it (ADR 119). The relationships of Payments,
  Moderation and Messaging no longer say `planned`, and those of Booking and Listings name the event.

## When to revisit

- If the benchmark shows that the calls themselves cost the most, not the choosing between them: a composed step that runs one owner's
  command on the journey's word would change ADR 171, and would be decided then.
- If a correlation is missing in practice, such as a booking that must be found by its quote: Booking keeping the quote it was made
  from is Booking's change, decided on its own.
