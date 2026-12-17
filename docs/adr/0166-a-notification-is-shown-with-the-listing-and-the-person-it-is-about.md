# 166. A notification is shown with the listing and the person it is about

Date: 2026-12-17. **Accepted**, by the maintainer, on the request to show in the notifications the photo and the name of the listing
and the traveller or the host, according to the notification. It completes the inbox of notifications (the bell and its list, which no ADR recorded).

## Context

The inbox lists an account's notices as a title, a line and a page (the bell and its list). A notice keeps what it needs to be sent, and no more:
a booking's or a listing's id, the stay's dates, the language it was owed in. It does not keep the listing's title or photo, nor
the name of the other side of the stay. A host with several listings, or a traveller with several stays, reads « Nouvelle demande
de réservation » three times and must open each one to know which place and whom it is about.

What a listing is called and what it looks like are Listings' facts; who stays and who hosts are Booking's; the name a host reads
of a traveller (the first name and the initial of the last) is Accounts', from the passport (ADR 145). They change after the notice
was owed: a listing is renamed, its cover changes, a traveller gives their name.

## Decision

- **Each notification of the inbox is answered with what it is about**, read when the inbox is read, never kept in the notice:
  - `bookingId` and `listingId`: the booking or the listing the notice names, or null;
  - `listing`: `{ id, title, photo }`, the listing's title in the language the notice was owed in and the address of its cover
    photo (null when it has none), or null when the notice names no listing or the listing is no longer read;
  - `person`: `{ name, role }`, the other side of the booking for the account that reads it — the traveller (`role: traveller`)
    for its host, the host (`role: host`) for its traveller — named by the first name and the initial of the last name of their
    passport, or null when there is no booking, the reader is neither side, or that side has not given a name.
- A notice about an account itself (a welcome, the terms, a password) names none of them, and the inbox shows it as before.
- **Notifications asks in its own words**, through the port `INotificationSubjects` it owns (`ofBooking`, `ofListing`), answered by
  one adapter over Booking's, Listings' and Accounts' read models (`NotificationSubjects`). Two relationships are declared for it in
  the context map: Booking → Notifications and Listings → Notifications, owned port; Accounts → Notifications already is one.
- The site shows the cover as a thumbnail beside the notification and « title · name » under its line; with no listing, the
  notification is shown as before.

## Consequences

- A renamed listing, a new cover or a name given later show in every notification, old ones included, and a listing no longer read
  simply drops its thumbnail. The inbox never shows more of a person than a host already reads of a traveller.
- Reading the inbox reads up to one booking, one listing and one passport per distinct subject of its fifty notifications; they are
  read once each per request.
- The MCP clients and the app read the same fields from `GET /notifications`.
