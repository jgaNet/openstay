# 129. The site is an installable app, and four notices are pushed to the devices an account turns on

## Context

The notices were sent by email only (ADR 12 and the notices after it), and the site had no page to read and answer messages: the
new-message email led to the bookings page, where no conversation is shown. On 8 December 2026 the owner asked for a chat page on
the site, and for a web app that receives notifications. Asked which notices, they chose four: a new message, a booking request, a
booking confirmed, a booking cancelled; asked for the settings, the same as the email's; asked for the order, both at once.

## Decision

- **The site is installable.** It serves a web app manifest and a service worker at its root (`site/manifest.webmanifest`,
  `site/sw.js`): installed, it opens on the site, in its own window, with the brand's icons. The service worker caches nothing:
  the site is read from the network as before; it is there to receive pushes and open the page a tap names.
  The home page offers it (`site/install.js`): a button in the bar, a band of its own and a link in the footer ask the browser
  to install it where the browser offers to, and otherwise open the steps for the device (Safari's Share menu on iPhone and
  iPad, its File menu on a Mac, the browser's menu elsewhere); once the site runs as the app, they are hidden.
- **Messages have a page.** `/messages/` (and `/en/messages/`) lists the account's conversations, latest first, with their unread
  messages, and shows one at `#<id>`: its messages, a box to write, files to attach, a message to report. It reads and writes the
  Messaging routes that existed; opening a conversation marks it read. A traveller starts one from a listing, a host and a traveller
  from a booking. The new-message email and push lead to it.
- **A device is subscribed by its account.** Notifications keeps a `PushSubscription` per device: its endpoint and keys, as the
  browser's Push API hands them over, for one account. `SubscribeToPush` (`POST /accounts/me/push-subscriptions`, answered at once
  with its id) and `UnsubscribeFromPush` (`DELETE /accounts/me/push-subscriptions/{id}`) are the account's; a device is its
  endpoint, one subscription stands for it at a time, and another account subscribing it ends the first. `GET
  /push-subscriptions/key` answers the key a browser subscribes with, to anyone, null when nothing is pushed.
- **Push is a second way to tell a notice, not a second notice.** The scheduled sender, when it records a notice's email as
  accepted, pushes it once to the devices standing for its recipient. A notice is owed only under the account's preferences
  (request 75), so a kind turned off is neither emailed nor pushed; there are no push settings beyond turning a device on or off.
  The push says what happened, in the notice's language, with the page to open, and nothing the email would not carry (never a
  message's text). A device the push service says is gone (404, 410) has its subscription ended (`expired`).
- **Web Push, signed with VAPID.** The pushes follow the Web Push protocol (RFC 8030, RFC 8291, RFC 8292) through the `web-push`
  library. The key pair is configuration: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (a secret of the deployment, never committed),
  signed for `VAPID_SUBJECT` or `MAIL_FROM`. Without the pair nothing is pushed, and the site offers no push.

## Consequences

- Pushing depends on the email being sent: without a notice service nothing is owed, so nothing is pushed either.
- On iOS and iPadOS (16.4 and later), a web page receives pushes only once added to the home screen; the account page says so.
- A crash between recording a notice's acceptance and pushing it loses the push, never the email; a push sent twice shows once,
  under its tag.
