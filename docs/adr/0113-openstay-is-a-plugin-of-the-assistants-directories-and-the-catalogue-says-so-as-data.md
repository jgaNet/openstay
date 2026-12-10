# 113. OpenStay is a plugin of the assistants' directories, and the catalogue says so as data

Date: 2026-11-30. **Implemented**; proposed for the maintainer. Extends ADR 101 (the exposure as data), ADR 104 (the delegation) and
ADR 105 (the remote transport) to what a public directory of plugins — OpenAI's, shared by ChatGPT and Codex, the first
one aimed at — asks of a remote MCP server before it lists it. Decides nothing of the domain.

## Context

A person's assistant is, for most people, the one their chat product gives them. Those products no longer take a plugin
written for them (OpenAI's 2023 manifests are gone, its 2025 "apps" were folded in): since September 2026 they take one
thing, a **plugin** — a package of skills (instruction files) and the address of a remote MCP server, published once in
a directory shared by ChatGPT and Codex, after a review. The server is what OpenStay has (ADR 99, ADR 105): Streamable
HTTP, stateless, OAuth 2.1 with the protected resource metadata (ADR 103), one tool per fragment (ADR 101), the engaging
ones on the person's approval (ADR 100). The review reads what the server advertises — tool names, descriptions,
schemas, annotations, `_meta`, the server's instructions — stores it as the published contract, and re-reads it daily; a
tool whose definition changed is held until it passes again.

What the directory asks that the catalogue did not say, as of its documentation read on 30 November 2026:

- **Per tool, who may call it**: a `securitySchemes` list in the tool's `_meta` — `noauth` for a tool anyone may call,
  `oauth2` with its scopes for a signed-in caller's. Without it, and without a challenge on the refusal, the client never
  opens its sign-in for that tool: it does not read the structured `AuthenticationRequired` of ADR 105, which is
  OpenStay's own shape.
- **On a refusal for want of a caller or a scope, a challenge**: `_meta["mcp/www_authenticate"]` on the error result,
  the `WWW-Authenticate` a 401 would carry — the metadata URL, `error`, `error_description`, and the scope wanted —
  which the client opens its sign-in, or its step-up to more scopes, on.
- **Descriptions in the person's words**: no internal jargon, no opaque identifier. The catalogue's descriptions ended
  with `[Booking.QuoteStay; risk L2; signed-in caller, scopes booking:write]` and cited decision numbers; a reviewer
  reads that as jargon, and a model as noise.
- **One profile tool**: the authenticated read that tells connected accounts apart, marked `openai/profile`.
- **Proof that OpenStay owns the host**: a token the directory hands at submission, read back at
  `/.well-known/openai-apps-challenge`, as plain text.
- **Accurate annotations**, which the catalogue had (`readOnlyHint` from `read_only`, `destructiveHint` at L4,
  `openWorldHint` false: OpenStay is a bounded account, not the open internet).
- **Which scopes the link asks for.** The client reads `scopes_supported` from the protected resource metadata and
  asks the person for them at the link; the package may narrow the default. ADR 104's consent is scope by scope, and a
  person who lets an assistant read their bookings has not let it pay.

## Decision

- **The catalogue says it as data, from the fragments, with no second declaration.** The transport derives each tool's
  `_meta` from its fragment (ADR 101): `securitySchemes` from `security.caller` and `security.scopes`; the short texts a
  client shows while the tool runs and once it ran, from the tool's name; `openai/profile` from a new `mcp.profile`
  flag, true of one fragment, the read of the signed-in account, a personal read under `profile:read` (the check
  refuses a second one, or one that is not that); and what the fragment decided — the operation, its context, its risk,
  its approval — under OpenStay's own keys (`openstay/operation`, `openstay/risk`, …), where it was in the description's
  tail. The description is the fragment's alone, in the person's words: what the tool does, when to call it, what it
  refuses, by name. The check holds every description to that: no decision number, no risk level, no scope.
- **A refusal for want of a caller or a scope carries the challenge in its `_meta`**, beside the structured refusal
  ADR 105 keeps: `Bearer resource_metadata="…", error="insufficient_scope", error_description="…", scope="…"`, the
  scopes being the tool's for a missing caller and the missing ones for a short token. Over STDIO, which names no
  metadata, there is no challenge: nothing there can sign in. Nothing of what the call is held to changes: the fragment's
  scopes at the transport, the delegation on every call (ADR 104), the handler for the caller.
- **The link asks for the reads and the asking; a write is granted when first refused.** The protected resource
  metadata keeps naming the ten scopes OpenStay publishes (that is what the document means). The plugin's package, when
  it is made (a later decision records it), asks the person at the link for the five `:read` scopes and `profile:write`
  — the one an assistant needs to ask the person's approval (ADR 110), without which it can prepare nothing engaging —
  and for each `:write` on the first `InsufficientScope` of a tool that needs it, through the challenge above, which the
  client answers by re-authorizing with the scope added. The person grants `booking:write` the first time their assistant
  wants to quote a stay, not at the link, and `payment:write` the first time it wants to pay; the delegation of ADR 104
  records the scopes as they grow.
- **The host is proved by a token from configuration**: `OPENAI_APPS_CHALLENGE`, served at the well-known path as
  plain text when set; the path answers 404 otherwise. It is a secret of nobody's and a route of no context's.
- **No UI yet.** The directory renders a tool's answer itself; a component (the standard MCP Apps profile) is optional,
  and the guideline is to keep every tool useful without one. A card for a comparison or a booking is a later decision.

## Consequences

- The transport's `tools()` changes shape: the description is shorter, `_meta` is new. A client that read the
  description's tail reads `_meta` now; the MCP end-to-end suite holds both, and the texts to 64 characters.
- A fragment's description that names a decision, a level or a scope is refused by the check; the eighteen that cited
  ADR 100 and the three that cited ADR 110 or ADR 112 were reworded, the sentence kept.
- The published contract is the server's live catalogue: a fragment reworded is a tool held until it passes the
  directory's check again, so a description changes for a reason, and a tool is never renamed in place (the old name is
  removed and the new one reviewed as new).
- What remains for the plugin to exist, and what this decision does not do: the package itself (manifest, skills, the
  scopes asked at the link), the tenant's OpenID scopes the directory wants for its workspace domain restrictions, a
  public host, the submission — each a later slice; the first two are decisions of their own.

## Alternatives considered

- **A second catalogue, written for the directory.** One more place for a tool's name and description to drift from
  the fragment, and the check of ADR 101 holds only one. Refused.
- **Ask every scope at the link.** Simpler for the client, and ADR 104's consent reduced to one "allow all". Refused:
  the step-up exists for this.
- **Keep the jargon in the description, for the model.** A model reads `_meta` as it reads a description, and a
  reviewer reads the description as the person does. Refused.
