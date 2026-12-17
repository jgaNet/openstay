# 172. A grant is presented by a short-lived opaque token, shown only in an Akoste page, and checked in the scanner page

## Context

The brief asks for QR presentation with replay protection, no personal data in clear, and that no assistant can obtain a
secret or a reusable token. An MCP client gives no camera, and a token in a conversation is a token in a transcript.

## Decision

- **Presenting a grant creates a token**: random (256 bits), stored hashed on the grant, valid for a short configurable time
  (60 seconds by default), one live token per grant, invalidated by a consumption or a revocation. It carries no personal data.
- **The token is shown only in an authenticated Akoste page** (the passport's wallet). An assistant is given a link to that
  page, like a photo upload link (ADR 130), never the token; no MCP tool consumes a grant or records an entry.
- **Controllers check in « Akoste Access Scanner »**, a page of the site using the browser's camera, with manual entry of the
  code as a fallback. What a controller sees is the decision and, only if the policy asks for it, the holder's first name and
  passport photo — never an email, a date of birth or a history.
- How the scanner's verification and consumption are answered (at once, or through an operation) is decided in the storm of
  milestone 5, under API-CALLER-AT-TRANSPORT.

## Consequences

- A screenshot of a QR code is useless a minute later, and useless after the entry.
- A dynamic QR code does not prove who carries it; a policy that needs it asks for additional verification.
