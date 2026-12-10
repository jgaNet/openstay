# 112. An agent starts a payment on the person's approval; the person pays at the provider

Date: 2026-11-29. **Implemented**; proposed for the maintainer. Amends ADR 104 ("and not pay") under ADR 100 (the approval), as
ADR 100 already did for publishing.

## Context

ADR 104 drew the line of what a person lends an assistant with "not pay, not publish, not close the account". Publishing
has since crossed it, on the person's approval bound to the listing's terms (ADR 100): the line was never "an agent does
nothing engaging", it was "nothing engaging on an agent's word alone". Paying a booking is the last step of the
traveller's journey the agent cannot take, and a traveller who booked through their assistant is sent to the web for it.

What paying is, at OpenStay: `PayBooking` asks the provider for the payment of the booking's total and answers the
provider's page (`payUrl`), where the person enters their means of payment themselves; the payment is then `pending`,
and the webhook says when it is paid. OpenStay never holds a card, and neither would an agent: the step an agent could
take is asking the provider for the payment and handing the person the page. That step is not nothing — it opens a
payment at the provider under the booking's reference, and a booking whose payment is under way keeps its dates — and
the brief's table puts paying at L4.

## Decision

- **An agent may start the payment of the person's booking, on the person's approval, and the person pays at the
  provider.** `PayBooking` takes an optional `approvalId` like the other engaging operations: used before its
  transaction for `PayBooking` and the payment's digest as it stands (the booking, the status, the amount and currency,
  what was refunded, the transfer's state — the digest `get_booking_payment` answers), given back when the payment is
  then refused. The tool `pay_booking` (L4, `payment:write`, `approval: required`) answers what the route's operation
  answers: the provider's payment id and the page to pay on, which the agent hands the person. Asking again for a
  payment under way answers the same page, as the command does.
- **Nothing else moves.** The person's means of payment stays theirs, entered at the provider's page under the
  provider's own session; a payment that requires an action is the person's to act on (`actionUrl`); the webhook, not
  the agent, says when the booking is paid. Paying a host directly by bank transfer stays the person's, at their bank:
  `get_payment_instructions` says where.
- **The web asks for none**, as for every engaging operation: `POST /v1/bookings/{id}/pay` under the person's own
  session starts the payment as before.

## Consequences

- ADR 104's "not pay" reads "not pay on its own word": the scope `payment:write`, whose consent text already said "Pay
  for a booking you approved", now lends exactly that.
- A traveller's agent that books (`confirm_booking`) and pays (`pay_booking`) asks two approvals: one bound to the quote,
  one to the payment as it stands once the booking is made. One approval for both would bind an intention that does not
  exist yet when the first is asked.

## When to revisit

If the provider offers a payment the person has saved a means for, which succeeds without their action, starting it
becomes paying it, and the approval's digest should then carry what the provider would charge and how.
