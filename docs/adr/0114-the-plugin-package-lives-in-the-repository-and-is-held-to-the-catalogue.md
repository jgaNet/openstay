# 114. The plugin package lives in the repository and is held to the catalogue

Date: 2026-11-30. **Implemented**; proposed for the maintainer. The second slice ADR 113 announced: what a directory of plugins
installs, beside the server it reaches.

## Context

A directory of plugins (OpenAI's, shared by ChatGPT and Codex) installs a package: a manifest, skills (one `SKILL.md`
per workflow, the same format as this repository's `.claude/skills`), the address and the authentication of one remote
MCP server, the listing a person reads before installing, the cases a reviewer runs. It holds no code: the server is
OpenStay's `/mcp` (ADR 105), and the directory reads the tools from it (ADR 113). What the package says, the server
cannot: how the tools are to be sequenced for a goal (a skill), which scopes the link asks for, what the listing says,
what the reviewer should try.

Two things could drift: a skill that names a tool the catalogue no longer has, or an engaging tool without the approval
that runs it; and the scopes the link asks for, decided in ADR 113, written in the package by hand.

## Decision

- **The package is `plugins/openstay/`, in this repository**, versioned with the server it reaches, and zipped as it is
  at submission. A local marketplace at the root (`.agents/plugins/marketplace.json`) lists it, so that the desktop
  application installs it from a checkout for a test.
- **Five skills, the workflow layer and no rule**: `get-started` (the onboarding: what the plugin does, when it signs in,
  how an approval works), `find-a-stay` (the public comparison on the full price, the prompt of ADR 99 as a skill),
  `book-a-stay` (quote, approval, booking, payment at the provider, dates, cancellation), `host-bookings` (requests,
  calendar, conversations, reviews), `host-money` (payments, payouts, refunds on a preview, bank details on a stored
  proposal). A skill says which tools, in which order, what to show, where to stop — the approval is always the
  person's, the link is always handed over, nothing is granted by a tool — and decides nothing the domain decides:
  every refusal it names is the exception the handler returns.
- **The package is held to the catalogue by a check** (`src/Bootstrap/Mcp/plugin.spec.ts`): every snake_case word in
  backticks in a skill is a tool the fragments declare; every engaging tool a skill names comes with `request_approval`;
  every tool a review case names exists; five positive cases and three negative; the listing within the directory's
  limits; the MCP configuration one server over Streamable HTTP, mixed access, the client identified by its metadata
  document, no header and no secret, and `defaultScopes` exactly the five `:read` scopes and `profile:write` (ADR 113);
  the skills name no provider — the directory asks for provider-neutral instructions, and a skill written for one
  assistant is wrong for the next — and carry no secret.
- **The published contract is a file of the package**, `tools.json`: the server's instructions and every tool as the
  directory's scan reads them (name, title, description, schemas, annotations, `_meta`), written from the fragments and
  the table by `yarn plugin:catalogue --write` and held equal to the catalogue by the same check, as the inventory is
  held to the tree. The directory stores that contract at the scan and re-reads it daily, holding a tool whose
  definition changed until it passes again; a diff on the file in a pull request is that change, seen where it is
  decided and not a day later in the portal.
- **The placeholders are the publisher's**: the production URL, the four listing pages (website, support, privacy,
  terms), the verified name, the recording, the brand's icon. The README lists them; the check cannot hold a URL to
  resolving, and the upload does.

## Consequences

- A tool renamed in the catalogue fails the check until the skill follows: the skill and the fragment move together.
- The privacy policy the listing points at must name what the tools return of a person: that is a page to write before
  the upload, not a line of this repository.
- The tenant's OpenID scopes and user-info endpoint, which the directory wants for its workspace domain restrictions,
  are the third slice, in `deployments/auth0`.

## Alternatives considered

- **A separate repository for the package.** The check could not read the fragments; a skill would drift from the
  catalogue a release later. Refused.
- **One skill per tool.** The tools describe themselves; a skill is a workflow across several. Refused.
- **No skills, the MCP server alone.** The directory accepts it, and the model would then have to find the approval
  sequence from the descriptions on every booking. The skills are where that sequence is said once.
