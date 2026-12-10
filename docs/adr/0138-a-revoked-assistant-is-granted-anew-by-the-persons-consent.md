# 138. A revoked assistant is granted anew by the person's consent, and the tokens of before stay refused

Date: 2026-12-09. **Implemented**; proposed for the maintainer, who asked for it the same day. Amends ADR 104 (a revocation was final
for the pair) and ADR 137 (the consent is `UseAgentAccess`). Answers the hot spot the agent-access storm left "for a
later session".

## Context

ADR 104 made a revocation final for an (account, client) pair: every later call of the pair is refused
(`AccessRevoked`). ADR 137 made the consent on OpenStay's own page the delegation, through the same command an agent's
call runs, `UseAgentAccess`. Together they lock a person out of a client for good: a client's id does not change (ChatGPT's
is `https://chatgpt.com/oauth/client.json`), so a person who revoked ChatGPT once and connects it again signs in, gives
their second factor, consents, and is answered `access_denied` — "The account revoked this client's access" (production
log, 9 December 2026). The person has no way out.

What the revocation protects is still worth keeping: an assistant the person stopped stays stopped, whatever token it
still holds, until the person says otherwise.

## Decision

- **The person's consent lifts a revocation; an agent's call never does.** A command of its own, `ConsentAgentAccess`
  (route `POST /accounts/me/agents/consent`, as every command has one, and the one the consent page runs), opens the
  access on a first consent, notes it while it stands, and grants it anew when it was revoked. `UseAgentAccess`, which
  the transport runs on every call of an agent, still refuses a revoked pair.
- **Granted anew is granted from nothing.** `AgentAccess.consent` clears the revocation, sets `grantedAt` and
  `lastUsedAt` to the consent's time, keeps only the scopes of this consent (none of those lent before), and records
  `AgentAccessGranted`, as a first grant does. The access keeps its id: the person's page shows the same agent, granted
  again.
- **The tokens of before stay refused.** An access token is a JWT that holds until it expires; without more, one issued
  before the revocation would be honoured again as soon as the pair stands. OpenStay's authorization server writes the
  grant into each access token (`https://openstay.app/grant`, beside the session epoch), and the verifier refuses a
  token whose grant is no longer kept. A revocation already forgets the pair's grants (ADR 137); a consent makes a new
  one. No time is compared: the grant is there or it is not. A token issued before this record carries no grant and is
  held to its expiry (one hour) alone.

## Consequences

- One behaviour on `AgentAccess` (`consent`), one command and route in Accounts, one claim in OpenStay's access tokens.
  No schema change: the access row is updated in place.
- A token of another issuer (Auth0, while it is accepted) has no grant claim; that issuer's consent never reaches
  OpenStay's page, so its pairs cannot be granted anew there, and a revocation stays final for them.
