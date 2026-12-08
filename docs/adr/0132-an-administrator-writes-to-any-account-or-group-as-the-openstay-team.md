# 132. An administrator writes to any account or group of accounts, as the OpenStay team

## Context

An administrator had no way to write to an account inside OpenStay: a conversation is between a traveller and the host side of a
listing (ADR 54), and the administrators are neither. They need to write to one person (about a listing, a claim, a payout) and
to many at once (a change of the terms, a new feature, a city's new rule). On 8 December 2026 the owner asked to send a message,
as an administrator, to any account or group of accounts, and chose: a conversation the account answers; delivered in the app,
by email and by push; to chosen accounts, every host, every traveller or everyone; from an administrators' page and over MCP.

## Decision

- **One conversation per account with the team.** Messaging keeps a `TeamConversation` per account, apart from the conversations
  about a listing. The account writes in it, and may start it (`WriteToTeam`); every administrator writes in it as the team. The
  account reads the team's messages as "OpenStay team", never which administrator wrote them; the administrators read who did.
  A message is a text of 1 to 2,000 characters, as in any conversation; it carries no file and is reported by no one: an account
  that objects answers.
- **A message to a group is one decision, written in each conversation.** `MessageAccounts` takes an audience and a text: chosen
  accounts (1 to 500 ids), every host (an account that hosts a listing that is not archived), every traveller (an account with a
  booking) or everyone. The audience is read when the message is sent, through ports Messaging owns over Accounts', Listings' and
  Booking's read models; it holds open accounts only, never a demonstration account, and a group never holds the administrator who writes. A chosen account that is closed or does not
  exist refuses the message (`UnknownRecipients`, with their ids), and so does a group nobody is in (`NoRecipients`). The
  message is a `Broadcast`, recorded once (`BroadcastSent`), and written in the team conversation of each recipient, in the same
  transaction: it reaches all of them or none, and a conflict with an account writing at the same moment runs the command again.
  A reply in one conversation is the same command, to one chosen account.
- **Told as a new message is.** Each message the team writes is announced as `TeamMessageSent`, with the account it is for;
  Notifications owes that account the notice of a new message, by email and by push, under the account's preference for
  messages and the window of its conversation (ADR 57, ADR 129): a broadcast tells each account once. The link opens the team
  conversation in the messages page. A message the account writes tells no administrator: they read the conversations with the
  team on their page, the latest first, with the messages no administrator has read yet.
- **Read by each side.** The account marks the conversation read for itself; an administrator marks it read for the team, and so
  for every administrator. The account's unread count of all its conversations counts the team's messages too.
- **Written down once.** A broadcast is said to the audit log as `AdministratorDecided` (`accounts-messaged`), its subject the
  broadcast, its note the audience and the number of accounts reached (ADR 70).
- **From a page and from an assistant.** `/admin/messages/` lists the conversations with the team, opens one to read and answer,
  and writes to a group, saying how many accounts it will reach (`CountAudience`) before it is sent. Over MCP the same operations
  are the administrators' tools, under `moderation:read` and `moderation:write`; a message to a group runs on the administrator's
  approval (ADR 100).

## Consequences

- A broadcast to everyone writes one message per account in one transaction: it is as long as the accounts are many, and it is
  the one command that is. When the accounts are many more than today, the fan-out moves to a reaction per recipient, and the
  broadcast stays the one decision.
- An account sees the team's conversation in its messages only once the team wrote to it or it wrote to the team.
- No administrator is told of an account's answer: they read their page. A notice to the administrators is a later decision.
