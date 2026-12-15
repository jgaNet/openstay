# 153. Each administrator is told when an account writes to the team, and reads the team's conversations in the messages page

## Context

ADR 133 gave every account a conversation with the OpenStay team, and decided that a message an account writes there tells no
administrator: they read the team's conversations on their own page, `admin/messages/`. In practice an account's question
waited until an administrator happened to open that page. On 15 December 2026 the owner asked for each administrator to be told
by email and push when an account writes to the team, and for a channel in the messages page reserved for the administrators.

## Decision

- **Each administrator is told.** A `TeamMessageSent` the account wrote (`fromTeam: false`) is owed, by Notifications, to each
  administrator as a notice of a new message to the team (`team-message`): by email and by push, under each administrator's
  preference for messages and the window of the conversation (ADR 57, ADR 129), in each administrator's language. An
  administrator who wrote it is not told; a message the team writes is still owed to the account as a new message (ADR 133).
- **Who the administrators are stays Accounts' decision** (ADR 41). Notifications asks a port of its own, `IAdministrators`,
  answered by an adapter over Accounts' read model (`findAdministratorIds`: the accounts whose email is one of the
  administrators'). This is one more contract of the relationship Accounts → Notifications the map declares already.
- **The administrators' channel in the messages page.** For an administrator, the messages page shows a "Team inbox" channel
  above the conversations: each account's conversation with the team, the latest first, with what no administrator has read.
  Opening one reads it (`GET /team-conversations/{id}`), marks it read (`MarkTeamConversationRead`) and answers it as the team
  (`MessageAccounts` to that one account). The notice's link opens it (`messages/#inbox-<id>`). The administrators' unread
  count is part of the badge of the messages page. `admin/messages/` stays, for writing to a group.

## Consequences

- An account's message reaches the administrators at once, in the place every account already reads its messages.
- Several administrators are each told of the same message; the window of each one's conversation keeps it to one notice per
  window and administrator.
- Amends ADR 133 on how an account's answer reaches the administrators.
