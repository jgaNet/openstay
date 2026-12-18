# Contexts

One folder per bounded context, each with the four layers (`Domain`, `Application`, `Infrastructure`, `Presentation`)
and its wiring file `module.local.ts`, and each declared in `conventions/typescript.yaml` so that the import rules
apply to it. Each context's purpose, its language and its relationships to the others are in
[`conventions/domain.yaml`](../../conventions/domain.yaml) (`yarn architecture context <id>` answers one); the decisions
are under [`docs/adr`](../../docs/adr/README.md).

| Context | What it is for |
|---|---|
| [`Tracker`](Tracker) | What became of each command: every operation the bus dispatches is recorded with its outcome, so that a caller answered 202 can follow it to success or refusal. |
| [`Accounts`](Accounts) | Who someone is: an account, the roles it has (traveller, host or both), and how it proves itself. |
| [`Listings`](Listings) | The places hosts let: what each one is, what it costs, its terms, and whether it can be found and booked. |
| [`Booking`](Booking) | Turning nights into stays: the calendar of each listing, quotes, bookings and requests, their cancellation, and never the same night twice. |
| [`Notifications`](Notifications) | Telling people what concerns them through an outside service that may refuse or fall silent, until it accepts, once. |
| [`Payments`](Payments) | Money through the payment provider: what a booking owes and was paid, refunds, payouts to hosts, the ledger of every movement the provider confirmed, disputes, reconciliation and receipts. |
| [`Pricing`](Pricing) | What a stay costs, night by night, which discount applies and what the extra guests cost. |
| [`Moderation`](Moderation) | What people report to the administrators, kept open until an administrator closes it, and decided once for the subject reported, and says an upheld decision to the contexts it touches once per subject (ADR 58, ADR 65, ADR 66, ADR 67); and the accounts whose behaviour is a warning sign, flagged for the administrators (ADR 71). |
| [`Messaging`](Messaging) | What a traveller and the host side of a listing say to each other, inside Akoste: one conversation per traveller and listing, read by its parties only (ADR 54); and what an account and the Akoste team say to each other, one conversation per account, which the administrators write in to one account or to a group (ADR 133). |
| [`Reviews`](Reviews) | What the two sides of a stay that took place say of each other: the traveller reviews the stay, the host reviews the guest, each once, in the 14 days after the check-out. |
| [`Backoffice`](Backoffice) | What administrators decided, written down once per decision as an audit entry nothing changes, and read by subject (ADR 70). |
| [`Regulations`](Regulations) | The rules a city sets for the places let in it: whether a listing there must show the registration number the town hall gave it, and the format that number must match. |
| [`Support`](Support) | What the two sides of a stay that took place say when something went wrong in it: a claim for amends, opened by the traveller or by the host side of the listing, answered once by the other side, and decided once by an administrator (ADR 74). |
| [`Sustainability`](Sustainability) | What an account gives to Akoste through the provider, alone or beside one of its own bookings: a donation that is never a booking's money, never a commission, and never on a statement, receipt or tax (feature 80, ADR 82). |
| [`Hotels`](Hotels) | An establishment — a hotel, a guest house — of an organisation that declared its trader information, its room types, and the units of each type: a unit is an ordinary listing, kept out of the search on its own, whose calendar, price, payment and reviews are the listing's; the type is what a traveller searches and reads, and Hotels allots a free unit to the dates asked for so that the quote and the booking are made on that listing as on any other (ADR 109). |
| [`Distribution`](Distribution) | The connection between an establishment and the channel manager it already uses (Channex first): its room types and rate mapped, what the channel manager says each type has free, costs and allows on each night said to Hotels in Akoste's words, and each booking made on Akoste told back (ADR 151). Declared before its first feature. |

`Tracker` is the context copied from the reference (ADR 27 of the reference): what any asynchronous application needs and
none competes on. The others are Akoste's business. `yarn architecture checklist context` says what a new context is
made of, and `yarn architecture checklist aggregate` what goes in its Domain.
| [`Trips`](Trips) | A traveller's trip, kept and shared with their group: its stages (where they sleep, with or without an Akoste booking) and its visits (what they see, on which day), added on the site or by the assistant, followed in each member's own calendar (ADR 175). Declared before its first feature. |
