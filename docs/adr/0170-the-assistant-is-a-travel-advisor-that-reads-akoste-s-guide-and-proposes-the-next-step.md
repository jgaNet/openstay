# 170. The assistant is a travel advisor that reads Akoste's guide and proposes the next step

Date: 2026-12-17. **Accepted**, by the maintainer, on the report that the assistant in ChatGPT advised poorly. It did not always show
the widgets and did not propose the right actions. The maintainer asked for an assistant that knows the application in depth and helps
the host or the traveller do what they want, with the personality of a travel assistant and advisor. It amends ADR 113 (what the
server says of itself) and ADR 101 (a tool is an operation of the inventory).

## Context

An assistant learns how to use Akoste from three things: the server's instructions, which it reads at initialisation; each tool's
description; and what each answer carries.

- **The instructions** were one paragraph of 8 KB. It opened with the platform's description and amounts in minor units. The rules
  that shape a conversation came later, or not at all: show with the widgets, propose what comes next. ChatGPT reads the
  instructions now, but weighs their first 512 characters most.
- **Ten tools that read what a widget shows** said so in their last sentence. Examples: `search_accommodations` beside
  `show_search_results`, and `get_my_bookings` beside `show_traveller_dashboard`. A model that reads the start of a description
  called the data tool, and the person saw JSON turned into prose.
- **The answers** said what is, never what may follow. An assistant shown a confirmed unpaid booking, a request waiting for its
  host, or a search that found nothing had to work out the next step alone, and often did not.
- **No place said how Akoste works as a whole.** The journey of a trip and of a listing, the rules of money and cancellation, and
  what a refusal means were spread over 230 descriptions and the decisions.

## Decision

- **The instructions open with the assistant's part.** Their first 512 characters stand alone: Akoste's travel assistant and
  advisor, a companion for the traveller and a coach for the host. They say to show with the `show_` widgets, propose two or three
  next steps after each answer, ask before anything that engages the person, and read `get_akoste_guide` when unsure.
- **How the assistant advises comes next**, in the person's language. It asks one or two questions at a time and recommends with
  its reasons. It anticipates what falls due and offers it. It may share general travel knowledge as its own advice. About Akoste
  it says only what the tools and the guide say. The rules that were there follow, unchanged.
- **A tool that reads what a widget shows says first that the widget is what the person sees.** The description opens with
  « To show … call show_… ». The tool itself is for chaining, or for a client that renders no view. `exposure.spec.ts` holds the
  first sentence of each such tool. A command that makes the thing a widget shows (`create_booking_quote`) still says to show it
  after.
- **Akoste's guide**, `src/Bootstrap/Mcp/guide/akoste-guide.md`, says how the application works and how to advise with it. It has
  eight topics:
  - overview, with who the assistant is;
  - the widgets;
  - the traveller's journey;
  - the host's journey;
  - the rules of bookings and money;
  - what to propose when;
  - administrators;
  - refusals and what to propose for each.

  The transport serves it itself, as the tool `get_akoste_guide` (whole, or `topic`) and as the resource `akoste://guide`:
  ChatGPT reads tools, not resources. Anyone may read it, and it reads no one's data. It is the one tool that is not an operation
  of the inventory: like the instructions, it is the server's own words about its tools. It is listed after the operations' tools,
  in the server's catalogue and in the plugin's published contract. `guide.spec.ts` holds two things: every topic is in the file,
  and every tool the guide names is served.
- **An answer carries the steps the person may take next, beside its data and never in it.** The tool's `content` gains a second
  text, « Suggested next steps to propose to the person… », with at most four steps, each naming the tool that takes it. The
  `structuredContent` that the views and the REST parity read is unchanged. The steps cover:
  - the traveller's bookings and one booking, read from the reader's side (pay a confirmed unpaid stay, the arrival, the review,
    a request waiting);
  - the host's bookings (answer a request before it expires);
  - a quote (book it on the approval);
  - a search (widen one that found nothing, look closer, quote);
  - a listing (dates, quote);
  - the host's drafts (the checklist).

  They are read from the answer alone (`nextSteps.ts`). They read no clock and decide no rule: a step that is not due is refused
  by its tool, by name.

## Consequences

- A model that reads only the start of the instructions knows its part, the widgets, the next steps and the guide. One that reads
  a twin tool's description is sent to the widget first.
- What to propose is said where the model reads it, at the moment it reads it: one sentence per step, in the answer of the tool
  that calls for it.
- The guide is a document to keep true. A tool renamed or removed fails `guide.spec.ts`. A rule changed in the code is not
  caught, and is brought to the guide with the change that makes it.
- A client that counted one text per answer reads two. A client that parses the first text as JSON is unaffected.
