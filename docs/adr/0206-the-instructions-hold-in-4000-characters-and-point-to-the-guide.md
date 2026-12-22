# 206. The instructions hold in 4000 characters and point to the guide

Date: 2026-12-22. **Accepted**, by the maintainer, who read the benchmark's finding and asked for it: « Oui, raccourcis les
instructions MCP ». Amends ADR 170 (the instructions and the guide).

## Context

The server's instructions had grown to 10 597 characters: the assistant's part, then how to advise, the approvals, the payment,
the listing checklist, the administrators, the passport photo, the arrival and every view. In the booking benchmark
(`docs/evaluations/agent-journeys`), Claude Code kept only the first 4 100 characters or so: the end of the approval rules
(read `get_approval` or `get_my_bookings` before asking again after an answer that did not come; a quote books once) and the
payment rule never reached the agent. It asked a second approval of the same quote after a timeout in 5 trials of 5, and a
sentence about booking journeys was followed only once it was moved to the head. Other clients keep less: ADR 170 already
wrote the first 512 characters to stand alone.

## Decision

- **The instructions hold in 4000 characters**, and a test holds them to it. They keep, in this order: the assistant's part
  (the first 512 characters, as ADR 170 decided), the approvals and what to do when an answer did not come, the payment of a
  booking confirmed, how to advise, what is data and what a refusal is, and where the rest is.
- **The rest is the guide's.** The instructions name the topics of `get_akoste_guide` to read before acting in a part: widgets,
  traveller, host, rules, administrators. The guide already held the listing checklist, the photos, another site's listing,
  the administrators' decisions, the passport photo and the arrival; nothing it lacked was in the instructions alone.
- **A rule whose omission costs a person money stays in the instructions** (an approval, a payment, a booking asked twice);
  everything else goes to the guide or to the tool's description.

## Consequences

- Every client reads the approval and payment rules, whatever it keeps of the instructions.
- An assistant that creates a listing or moderates reads one more topic of the guide before it starts; the instructions say so.
- A sentence added to the instructions now has to fit: the test refuses a text over 4000 characters.

## When to revisit

When the clients that matter keep the whole instructions, or keep less than 4000 characters.
