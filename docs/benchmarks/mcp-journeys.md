# The MCP benchmark: nine reference journeys

What an assistant does on Akoste for a person, played through the real MCP server over Streamable HTTP (`/mcp`), as a client
calls it (hardening plan, section H). The journeys are scripted: the tools are called in the order a careful assistant would call
them, and no model chooses them here. A mode where a model chooses the tools is in `tools/mcp-benchmark/model.ts`; it is run by
hand, never in CI.

The journeys are in [`src/Bootstrap/Mcp/benchmark/journeys.ts`](../../src/Bootstrap/Mcp/benchmark/journeys.ts):

| # | Journey | What the person asks |
|---|---|---|
| 1 | Trouver | a place in a town for two, three nights, and the free dates of the month |
| 2 | Comparer | two listings side by side for the same nights |
| 3 | Devis | a quote for given nights |
| 4 | Réservation approuvée | the booking of a quote, on the person's approval |
| 5 | Paiement | the payment of a confirmed booking, on the person's approval |
| 6 | Annulation et remboursement | the cancellation of a paid booking, and what is owed back |
| 7 | Gestion hôte | the host's dashboard, a night's price, a request accepted on the host's approval |
| 8 | Voyage | a trip planned, created, a stage added and a booking attached to it |
| 9 | Suggestions | a visit suggested on the trip, what to do now, what is left to do |

## What is measured

For each journey:

- **Reached its end**: what the person asked for is done, and the read that follows says so (the booking confirmed, the refund
  owed, the booking on the trip's stage).
- **Calls**: the number of tool calls and the tools in the order called.
- **Time**: the journey's, and each call's, p50 and p95. A `wait_for_approval` call lasts while the person grants on Akoste's
  page, so the calls' p95 in the journeys that wait on an approval is that wait (about 270 ms here).
- **Refused by the rule expected**: each journey makes at least one wrong call on purpose (a booking or a payment without an
  approval, impossible dates, a negative price, a stage that does not exist, another person's booking, a refund above what was
  paid), and it must be refused by the rule that should refuse it, by its name.
- **Lost answers answered the same**: each journey that waits on an approval, and the quote, asks again what was already done (the
  approval read again, the same booking asked again with the same key, the same payment asked again) and must get the same answer,
  with nothing run twice.
- **Provider requests**: what the fake payment provider received during the journey's calls. A payment asked again asks the
  provider nothing more.
- **Essential tools**: each journey names the tools that prove its outcome (for the booking, `request_approval`,
  `wait_for_approval` and `confirm_booking`); each must have been answered, not refused. When a model chooses the tools, a
  journey counts as reached only if it called them.

Each journey has two parts: its preparation, on the API (the people, listings, bookings, the payment, the request waiting, the
trip it stands on), neither timed nor recorded; and the assistant's calls, which are.

The application runs on a database of its own, against a fake payment provider (nothing reaches Stripe), with a stand-in
authorization server whose tokens say who they are. The approvals are granted on Akoste's API with the person's own session, as on
Akoste's page.

## How to run it

```bash
yarn bench:mcp            # three rounds, each on people and listings of its own
yarn bench:mcp 10 out.json
```

The database server is `TEST_DATABASE_URL`'s (or `DATABASE_URL`'s); the database it makes is dropped at the end. The script exits
1 if a journey did not reach its end in every round. `src/Bootstrap/Mcp/journeys.e2e.spec.ts` plays each journey once in CI and
holds the same three things.

## Results

One run of `yarn bench:mcp 3` on the development container (PostgreSQL 16 on the same machine), 23 December 2026:

MCP journeys, 3 round(s), 2026-12-23T14:25:46.698Z, 12 s

| Journey | Reached its end | Calls | Journey p50 / p95 | Call p50 / p95 | Refused by the rule expected | Lost answers answered the same | Provider requests |
|---|---|---|---|---|---|---|---|
| Trouver | 3/3 | 4 | 136 ms / 208 ms | 19 ms / 92 ms | 3/3 | 0/0 | 0 |
| Comparer | 3/3 | 3 | 77 ms / 79 ms | 16 ms / 36 ms | 3/3 | 0/0 | 0 |
| Devis | 3/3 | 3 | 69 ms / 71 ms | 16 ms / 28 ms | 3/3 | 3/3 | 0 |
| Réservation approuvée | 3/3 | 9 | 423 ms / 450 ms | 16 ms / 270 ms | 6/6 | 6/6 | 0 |
| Paiement | 3/3 | 7 | 356 ms / 362 ms | 13 ms / 267 ms | 3/3 | 6/6 | 3 |
| Annulation et remboursement | 3/3 | 8 | 393 ms / 403 ms | 15 ms / 267 ms | 6/6 | 3/3 | 0 |
| Gestion hôte | 3/3 | 10 | 410 ms / 439 ms | 14 ms / 268 ms | 6/6 | 3/3 | 0 |
| Voyage | 3/3 | 6 | 165 ms / 182 ms | 22 ms / 71 ms | 3/3 | 0/0 | 0 |
| Suggestions | 3/3 | 4 | 86 ms / 102 ms | 18 ms / 30 ms | 3/3 | 0/0 | 0 |

Tools, in the order called (✗ a wrong call made on purpose):

- Trouver: search_accommodations → search_flexible_dates → search_places✗ → search_places
- Comparer: show_comparison → check_availability✗ → check_availability
- Devis: create_booking_quote✗ → create_booking_quote → get_quote
- Réservation approuvée: create_booking_quote → confirm_booking✗ → request_approval → wait_for_approval → get_approval → confirm_booking → confirm_booking → get_my_bookings → get_booking✗
- Paiement: get_booking_payment → pay_booking✗ → request_approval → wait_for_approval → get_approval → pay_booking → pay_booking
- Annulation et remboursement: preview_refund✗ → get_booking → cancel_booking✗ → request_approval → wait_for_approval → get_approval → cancel_booking → get_booking_payment
- Gestion hôte: show_host_dashboard → get_host_bookings → set_nightly_prices✗ → set_nightly_prices → get_booking → accept_booking_request✗ → request_approval → wait_for_approval → get_approval → accept_booking_request
- Voyage: plan_trip✗ → plan_trip → create_trip → add_trip_stage → attach_booking_to_stage → get_trip
- Suggestions: suggest_trip_visits✗ → suggest_trip_visits → what_to_do_now → show_my_todo

What the scripted journeys do not measure: which tool a model chooses, how many tokens it spends, and how a real client (Claude, ChatGPT, Gemini)
renders the answers. The model mode measures the first two; the clients are tested by hand.

## With a model choosing the tools

`yarn bench:mcp:model --yes` prepares each journey as above, then hands it to a Claude model as the person's request, in French,
with Akoste's MCP tools and its server instructions and nothing else. The model calls the tools over the same HTTP endpoint. When
it asks the person's approval, the person grants it on Akoste, as a person would, and nothing else is done for it. An operation
that runs on the approval (ADR 119) counts as its tool answered: the model need not call it again.

For each journey it says:
- whether the model reached the end: every tool the journey names as essential was answered, and the model ended its turn;
- the tools it chose, in order, and the calls refused, by the rule that refused them;
- its turns, the tokens it read and wrote (and read from the cache), and the time.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
yarn bench:mcp:model --yes                                # Claude Opus 5.6, the nine journeys
yarn bench:mcp:model --yes --only book,pay out.json       # some journeys, the result in a file
yarn bench:mcp:model --yes --model claude-sonnet-5-6      # another model
```

It asks a paid API at every run, so it never runs in CI (it refuses to start where `CI` is set) and refuses to start without `--yes`.
The tools and the instructions are cached between turns. Claude Opus 5.6 needs the organization's 30-day data retention. Nothing
reaches Stripe: the payment provider is the scripted benchmark's fake.

No run is recorded here yet: the first is the owner's to start, with their credentials.

## The views under a simulated host

`tests/site/mcp-app.browser.mjs` (in `yarn test:site`) loads the views in Chromium, inside a host that speaks the MCP Apps bridge
as ChatGPT or any MCP Apps host does, under the Content Security Policy a host builds from the view's metadata. Every view the
server declares (17) is opened there:
- each on a phone, in light and dark, handed a refusal: it shows the rule's name, fits the width and passes axe's WCAG 2.2 AA
  rules. A view added later and never opened fails this test;
- each with its own cases: what it shows of an answer, what it asks in the conversation, and how it reads again. The comparison
  and the to-do list are covered since this change.

No native payment widget is simulated: a view asks for a payment in the conversation, and the payment itself is a link to the
provider's page, approved by the person on Akoste (ADR 100).

## Real clients

Tested by hand, by the owner. A client is marked tested once the nine journeys were played in it, with a date.

| Client | Status |
|---|---|
| Claude, web | not tested |
| Claude, mobile | not tested |
| ChatGPT, web | not tested |
| ChatGPT, mobile | views render, tried by the owner on 2026-12-23 (a trip planned in Provence): the trip and the comparison drawn; the comparison's cover was held to no frame, fixed (ADR 226) |
| Gemini | not tested |
| Muse | not tested (which product this names is still to be said) |
