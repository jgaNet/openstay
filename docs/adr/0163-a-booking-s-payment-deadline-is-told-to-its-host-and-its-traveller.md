# 163. A booking's payment deadline is told to its host and its traveller

Date: 2026-12-17. **Accepted**, by the maintainer, in the session of the payment-deadline storm. Builds on ADR 34 (an unpaid booking
lapses) and ADR 120 (an accepted request gives its traveller a day to pay).

## Context

A host saw three bookings « confirmée » in their notifications while the traveller saw the same three « caduque ». A stay booked at
once is confirmed before it is paid, and owes its payment within `PAYMENT_TTL_SECONDS` (an hour when not set, ADR 34). The host was
told « Réservation confirmée — Un séjour vient d'être réservé dans votre logement » at once, and nothing when the booking lapsed
unpaid: the notice was never undone. The traveller, for their part, was never reminded before the deadline.

## Decision

- **The host hears the stay awaits its payment.** The notice of a stay booked at once that owes a payment says it is booked and
  awaits its payment, and how long the traveller has to pay, in words (« 1 heure », « 15 minutes ») taken from Booking's deadline
  and Akoste's now when the notice is owed (`payWithinMinutes`). A free stay, and a notice owed before, keep the words of a
  confirmed stay. The kind is still `booking-confirmed`, under the host's preference for bookings.
- **The host hears of a lapse.** `BookingLapsed` now names the traveller and the host (two optional fields of the published
  language); Notifications owes the host a `booking-lapsed` notice once per booking, by email, push and in the inbox: the booking
  lapsed unpaid and its nights are free again. It cannot be turned off. A lapse published before the host was named tells nobody.
- **The traveller is reminded once before the deadline.** A sweep of Booking (`RemindPayments`, every `JOBS_INTERVAL_SECONDS`)
  reminds the traveller of each booking still confirmed, not paid, and whose lapse no proof of transfer holds, once its deadline is
  within `PAYMENT_REMINDER_SECONDS` (900 when not set): `Booking.remindPayment` records `PaymentReminderDue` once per booking
  (`payment_reminded_at`), translated into the integration event of the same name. Notifications owes the traveller a
  `payment-reminder` notice once per booking, with the minutes left, by email, push and in the inbox; a deadline already passed when
  the word arrives owes nothing. It cannot be turned off.
- No new relationship: Booking → Notifications already carries Booking's facts; it carries two more contracts.
- **The traveller's list says what was made when, and what is paid.** A booking as a screen reads it now carries `madeAt`, when it
  was made, and `paidAt` and `paidBy`, when and how Payments said it was paid (null until then), in every read of a booking, the
  list included. The API still answers a list the latest made first; « Mes réservations » shows it in three sections, one under the other: « En cours et à venir » (the stay
  under way, then the confirmed stays that are settled, nearest arrival first); « En cours de traitement » (a request waiting for
  its host, a confirmed stay still to pay, nearest arrival first); « Passées et annulées » (ended, lapsed, cancelled, declined,
  expired, the latest first); an empty section is not shown. Two bookings of the same nights read the latest made first. A confirmed booking that owes a payment shows
  a second pill, « payée », « déclarée payée » or « à payer », and each status has its own colour: paid in green, to pay in sun,
  lapsed, cancelled or declined in red. A confirmed stay also reads « bientôt » the day before its check-in and « en cours » from its
  check-in day to the day before it leaves, by the reader's own day (the browser's): what a traveller sees at a glance, not a rule
  of the domain.
- **French keeps its signs with their words.** In French, the space before « ! ? ; » is a narrow no-break space, the one before « : »
  and inside « » a no-break space, so a sign never starts a line on its own (« Bon voyage » and, alone below it, « ! »). The server
  sets its own words so in every French notice (inbox, push, email), never what a person wrote; the site's French pages and the
  French strings of its scripts are set so by `yarn typo:apply`, and `yarn typo:check` refuses one that is not, in CI.

## Consequences

- The same lead serves a deadline of an hour and one of a day (an accepted request, whose traveller was told to pay when it was
  accepted). A lead that follows the length of the deadline is a later decision.
- The words say a duration, not an hour: Notifications knows no time zone for a booking's host, and a duration reads the same
  everywhere. The inbox shows when the notice came.
- A booking lapsed before this record has no notice of its lapse; its host's earlier « Réservation confirmée » stays as it was.
