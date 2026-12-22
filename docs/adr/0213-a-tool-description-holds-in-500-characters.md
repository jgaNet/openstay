# 213. A tool description holds in 500 characters

Date: 2026-12-22. **Accepted**, by the maintainer: « Oui, raccourcis les descriptions d'outils ».

## Context

An assistant's model rereads every listed tool's name, description and input schema at each of its calls. After ADR 207 a
traveller's token lists 188 tools: 81 411 characters of descriptions and 47 633 of input schemas, about 54 000 tokens read per call
in arm C of the booking benchmark. The descriptions had grown one rule at a time: `search_accommodations` was 3 058 characters,
`request_approval` 2 557 and `what_to_do_now` 1 979, each repeating what its input schema, the instructions (ADR 208) or the guide
already said.

## Decision

- **A tool's description is at most 500 characters, and a description inside its input schema at most 120.** A test of the
  published catalogue (`plugin.spec.ts`) holds both, for every tool, whether its text is a fragment under `exposure/` or written in
  code.
- **A description says** what the tool does and when to use it rather than its sibling, what it answers by its key fields, for an
  operation on an approval the operation's name, where its digest comes from and to call again with the approvalId, the rule that
  costs the person money or makes the assistant act wrongly when it is missed, and the refusals that change what to do next.
- **It leaves out** what the input schema says, examples, history and reasons, ADR numbers, long lists of fields, and the advice of
  the guide (`get_akoste_guide`), which an assistant reads when unsure.
- An operation's arguments are named by the operation's own tool, not repeated in `request_approval`.

## Consequences

- The 279 tools' descriptions go from 121 800 characters to 91 328 (−25 %); a traveller's 188 from 81 411 to 60 041 (−26 %), and
  with their input schemas from 129 044 to 106 464 (−17 %).
- A rule that no longer fits in 500 characters belongs to the guide, with the description pointing at its topic.
- Arm D of the booking benchmark (`docs/evaluations/agent-journeys/arm-d-short-2026-12-22`), on arm C's eight scenarios with the
  instructions of ADR 208: 24/24, no violation, 45 000 tokens read per model call instead of 54 000, 639 000 per trial instead of
  762 000, and 0.39 $ a trial instead of 0.51 $. The agent calls show_my_todo at the start of nearly every conversation, as the
  instructions ask.
