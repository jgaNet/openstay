# 97. The operations dashboard is Backoffice's, and asks each context for its count through a port it owns

Date: 2026-11-13. Feature 99 (the operations dashboard). The storm (`conventions/storms/operations-dashboard.yaml`) decided its one hot spot
before the run: the dashboard lives in Backoffice (V5), which asks each context for its count through a port Backoffice owns.

## Context

An administrator needs one glance at what waits for OpenStay's people: bookings made today, payments that failed today, payouts held, reports
and claims to decide, tickets not answered. Each figure is another context's fact; Backoffice only gathers them.

## Decision

- **No new context.** `GetDashboard` is a query of Backoffice, `GET /admin/dashboard`, answered to an administrator only (`403` otherwise, asked
  of Accounts through `IAdministrators`). It changes nothing and writes no audit entry.
- **Four ports Backoffice owns**, each answered by an adapter over the other context's read model: `IBookingCounts` (Booking), `IPaymentCounts`
  (Payments), `IReportCounts` (Moderation) and `ISupportCounts` (Support, for claims and tickets alike). The relationships Booking, Payments,
  Moderation and Support → Backoffice are declared in the context map as owned ports.
- **Today** is the day of OpenStay's clock in UTC (`CLOCK_OFFSET_DAYS` applied), taken from the clock passed in from the wiring.
- **What is counted:** bookings whose `made_at` falls in today, whatever their status since; payments that failed today; held payouts; reports
  `OPEN`; claims `open` or `answered`; tickets `open`.
- **A failed payment is kept when it is learned.** Payments writes one line per provider payment that fails (`payment_failures`, keyed by the
  provider's payment id, at OpenStay's clock) in the transaction that makes the payment due again, so a webhook that comes twice counts once.
- **A held payout** is a paid payment whose check-in has begun, with no live payout and something left for the host (amount less fee less
  every refund), that waits because its host has no enabled payout account or because it is disputed. A host's weekday is not a hold.

## Consequences

- Five read-side methods are added: `countMadeBetween`, `countFailedBetween`, `countHeldPayouts`, `countOpen`, `countToDecide`, `countByStatus`.
- The `payments` side gains the table `payment_failures`; a failure before this feature is not counted.
