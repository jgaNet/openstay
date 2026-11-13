# Architecture decision records

Short notes on the choices a newcomer is most likely to question. Each one says what was decided,
why, what it costs, and when to revisit it.

| # | Decision |
|---|---|
| [1](0001-four-contexts-for-the-pilot.md) | Four contexts for the pilot, and how they relate |
| [2](0002-state-in-sqlite-and-tokens.md) | What the application knows is kept in SQLite, and a person proves who they are with a token (the state superseded by 44) |
| [3](0003-listings-asks-accounts-whether-a-host.md) | Listings asks Accounts whether an account is a host, through a port it owns, answered from Accounts' read model |
| [4](0004-booking-searches-listings-through-a-port.md) | Search is Booking's: it asks Listings for the published listings of a city through a port it owns, and keeps those its calendars allow |
| [5](0005-booking-keeps-the-calendar-and-listings-the-stay-limits.md) | Booking keeps each listing's calendar of blocked nights; the stay limits are a term of the listing that Booking reads through its port |
| [6](0006-booking-quotes-from-frozen-terms-and-asks-accounts-who-travels.md) | Booking gives a quote from the listing's terms as they are then, and asks Accounts whether the caller is a traveller through a port it owns; the tourist tax is a term of the listing |
| [7](0007-a-booking-is-its-own-aggregate-and-the-calendar-keeps-which-booking-took-which-night.md) | A booking is its own aggregate; the calendar keeps which booking took which night; the booking and the nights are one transaction |
| [8](0008-requests-hold-their-nights-until-decided.md) | A request holds its nights until its host decides or its time runs out; the calendar frees them by time, and a sweep records the expiry |
| [9](0009-a-confirmed-booking-is-cancelled-once-and-what-it-owes-is-owed-not-refunded.md) | A confirmed booking is cancelled once, by its traveller or its host; the booking decides what is owed back, the calendar frees its nights, and a refund stays owed until payments exist |
| [10](0010-a-booking-keeps-its-history-and-reads-contacts-from-accounts.md) | A booking keeps its history, written with it and with who made each change; each party reads the other's email from Accounts through a port Booking owns, once the booking is confirmed |
| [11](0011-a-relay-marks-a-fact-published-once-its-reactions-have-finished.md) | The outbox relay keeps an entry pending until its subscribers have finished with it, so a crash during a reaction loses no fact |
| [12](0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md) | A booking owes its host one notice, from the facts Booking publishes; the notice is offered to an outside service until it accepts it, under one id, and nothing is sent without a service |
| [13](0013-the-relay-acknowledges-once-reactions-committed.md) | The outbox relay acknowledges an entry once its reactions have committed |
| [14](0014-the-j3-session-no-new-context.md) | The second series of features needs no new context |
| [15](0015-search-filters-narrow-the-port-and-the-amenities-are-shared-vocabulary.md) | A search's filters narrow the port's answer, and the amenities are shared vocabulary in the shared kernel |
| [16](0016-listings-mounts-its-routes-from-the-root.md) | Listings mounts its routes from the root, with full paths, as Booking does, so that favourites are read at `/favourites` |
| [17](0017-a-listing-is-placed-and-a-search-takes-an-area-the-port-answers-the-box.md) | A listing is placed by its host, and a search takes an area: the port answers the candidates in the box |
| [18](0018-a-season-prices-each-night-and-a-quote-reads-the-nights-through-the-terms-port.md) | A season prices each night, and a quote reads the price of each night through the terms port |
| [19](0019-a-host-declares-the-discounts-and-a-quote-computes-the-one-that-applies.md) | A host declares the weekly and monthly discounts, and a quote computes the one that applies |
| [20](0020-a-host-declares-the-booking-window-and-a-quote-and-a-search-refuse-the-stays-outside-it.md) | A host declares the booking window, and a quote and a search refuse the stays outside it |
| [21](0021-a-host-declares-the-arrival-days-and-a-quote-and-a-search-refuse-the-stays-on-other-days.md) | A host declares the arrival days, and a quote and a search refuse the stays that start or end on other days |
| [22](0022-a-traveller-moves-a-confirmed-booking-and-the-calendar-takes-the-new-nights-in-one-transaction.md) | A traveller moves a confirmed booking, and the calendar releases and takes its nights in one transaction |
| [23](0023-a-hold-takes-its-nights-for-everyone-but-its-traveller.md) | A hold takes its nights for everyone but its traveller |
| [24](0024-a-host-reads-the-bookings-and-occupancy-of-their-listings.md) | A host reads the bookings and occupancy of their listings, asking Accounts through a port Booking owns who is a host |
| [25](0025-a-host-changes-several-listings-in-one-transaction.md) | A host blocks the nights, or sets the season, of several listings in one transaction, all or nothing |
| [26](0026-an-organisation-is-in-accounts-and-its-listings-are-asked-through-ports.md) | An organisation lives in Accounts, and it and its listings are asked of each other through ports |
| [27](0027-collaborators-are-read-when-the-command-runs.md) | Members of an organisation are Accounts' facts, and what they may do on a listing is read when the command runs |
| [29](0029-the-j4-session-payments-and-pricing.md) | Money becomes a context, and pricing will |
| [30](0030-the-routes-under-hosts-me-act-for-the-host-alone.md) | The bulk routes under `/hosts/me` act for the host alone, and a manager changes each listing through its own route |
| [31](0031-a-host-has-one-payout-account-and-only-the-provider-moves-it.md) | A host has one payout account, opened with the provider, and only the provider's word moves it |
| [32](0032-a-booking-owes-its-total-and-payments-holds-the-payment-due-until-the-provider-says-paid.md) | A booking owes its total: Payments holds the payment due until the provider says it is paid, and Booking shows it and keeps "paid" as a fact of its own |
| [33](0033-a-payment-waits-for-the-traveller-s-action-and-keeps-the-page-to-act-on.md) | A payment waits for the traveller's action at the bank and keeps the page they act on; the provider's word moves it on, and Booking shows the page |
| [34](0034-an-unpaid-booking-lapses-and-a-late-payment-is-refunded.md) | A confirmed booking owes its payment by a deadline Booking decides, lapses by a sweep when it is not paid, and a payment that succeeds for it is refunded in full |
| [35](0035-a-cancelled-booking-is-refunded-what-its-cancellation-owes-back.md) | A cancelled booking is refunded what its cancellation owes back, never more than was paid: Payments owes it on Booking's integration event, and the provider settles it |
| [36](0036-a-host-refunds-part-of-a-paid-booking-and-payments-asks-listings-who-may.md) | A host refunds part of a paid booking, never more than was paid: the payment holds its refunds, and Payments asks Listings who may, through a port it owns |
| [37](0037-a-host-is-paid-once-per-booking-when-the-stay-begins-and-the-account-is-enabled.md) | A host is paid once per booking, when the stay has begun and the host's account is enabled: the payment carries the host and the first night, and the payout is opened once per booking and asked under a key per booking |
| [38](0038-a-failed-payout-gives-way-to-a-new-one-and-a-booking-has-one-live-payout.md) | A failed payout reads `failed` and gives way to a new one under the next key; a booking has one live payout at a time, and a disabled account holds what is due (amends 37) |
| [39](0039-a-host-reads-a-ledger-the-provider-confirmed-line-by-line.md) | A host reads a statement of the money the provider confirmed, one line per fact, and the balance up to the range's end |
| [40](0040-a-host-declares-a-payment-paid-directly-and-it-is-never-verified.md) | A host declares a payment paid directly: a state of the payment that is never verified, that the provider never moves, that stops the lapse and gives no payout |
| [41](0041-an-administrator-reconciles-the-provider-with-the-ledger-and-accounts-decides-who-may.md) | An administrator reconciles a day of the provider's transactions with the ledger, matched by type and booking; Accounts decides who an administrator is, from ADMIN_EMAILS, and Payments asks through a port it owns |
| [42](0042-a-host-reads-the-tourist-tax-collected-per-city-from-a-ledger-the-booking-events-carry.md) | A host reads the tourist tax collected per city and month from a ledger the booking events carry the tax into: the tax is counted once the provider confirms the payment, refunded tax first, and read by check-in month |
| [43](0043-a-disputed-payment-holds-the-host-s-payout-and-a-lost-dispute-takes-its-amount-from-the-statement.md) | A disputed payment reads disputed and holds its host's payout until the dispute closes; a lost dispute takes the disputed amount out of the host's statement, and the payment reads the outcome |
| [44](0044-the-state-is-kept-in-postgresql.md) | The state is kept in PostgreSQL, one schema per context; a write takes the database's lock, so servers sharing it write one at a time, and a reaction records its message in its own transaction |
| [45](0045-pricing-becomes-a-context-and-a-stay-is-priced-through-it.md) | Pricing becomes a context: the seasons, the discounts and the extra guest fee of a listing move there, a stay's price lines are its rule, and a quote asks it for them through a port Booking owns |
| [46](0046-a-host-declares-a-last-minute-discount-and-a-stay-takes-the-largest-one-only.md) | A host declares a last-minute discount, and a stay takes the largest discount it could take, alone; the port states the stay's price at the moment it is priced |
| [47](0047-a-host-gives-promotion-codes-and-a-booking-takes-a-use-in-its-own-transaction.md) | A host gives promotion codes, a quote applies one as a candidate for the largest discount, and a booking takes a use in a transaction of Pricing's own, given back when the booking is refused |
| [48](0048-a-quote-keeps-the-price-of-each-night-and-a-booking-keeps-the-nights-of-its-quote.md) | A quote keeps the price of each night it priced, and a booking keeps the nights of the quote it was made from; the nights of a quote before this feature are not guessed |
| [49](0049-a-host-is-paid-daily-or-weekly-and-a-weekly-payout-pays-several-bookings.md) | A host is paid per booking or once a week, and a weekly payout pays several bookings under a reference of its own |
| [50](0050-a-host-reads-earnings-by-month-from-the-ledger-and-a-lost-dispute-counts-as-refunded.md) | A host reads their earnings by month from the statement ledger, and a lost dispute counts with the refunds |
| [51](0051-a-traveller-exports-their-data-and-accounts-assembles-it-through-ports.md) | A traveller exports their data, and Accounts assembles it through ports it owns |
| [52](0052-a-closed-account-keeps-its-row-without-its-email-and-asks-booking-for-stays-to-come.md) | A closed account keeps its row without its email and password, and Accounts asks Booking for the stays to come |
| [53](0053-who-reaches-a-command-is-said-once-and-the-transport-refuses-at-once.md) | Who reaches a command is said once, on its handler (`anonymous`), and the transport refuses a missing caller at once with `401`: `acceptCommand` for a command whose outcome is read later, `awaitCommand` for one answered at once |

The decisions behind the building blocks themselves are recorded in the reference:
https://github.com/jgaNet/clean-ddd/tree/main/docs/adr — copy the shape of one, number it, and link
it from this table and from wherever the rule is stated.
| [55](0055-contact-details-are-held-back-in-a-view-until-a-stay-is-paid-messaging-asks-booking-through-a-port.md) | Contact details are held back in a view until a stay is paid; Messaging asks Booking at read time through a port it owns |
| [56](0056-attachments-are-the-conversation-s-uploads-and-their-bytes-sit-behind-a-port-Messaging-owns.md) | Attachments are the conversation's uploads, and their bytes sit behind a port Messaging owns |
| [57](0057-a-message-notice-is-owed-once-per-window-and-kept-by-notifications.md) | A message is announced by Messaging as an integration event; Notifications keeps the window and owes at most one notice per conversation and account each period |
| [58](0058-a-message-is-reported-in-messaging-and-moderation-keeps-the-report.md) | A message is reported in Messaging and hidden from its reporter there; Moderation keeps the report for the administrators |
| [59](0059-a-stay-is-reviewed-once-by-its-traveller-in-a-new-context-that-asks-booking-through-a-port.md) | A stay is reviewed once by its traveller in a new context, Reviews, that asks Booking through a port; OpenStay's date is a clock every context is given |
| [61](0061-a-listing-and-a-host-are-rated-by-reviews-read-side-and-searches-ask-through-ports.md) | A listing and a host are rated from the published reviews by Reviews' read side; Listings and Booking ask for the ratings through ports they own |
| [62](0062-a-host-replies-once-to-a-published-traveller-review-in-the-stay-reviews-aggregate.md) | A host replies once to a traveller's published review, on the review in the StayReviews aggregate, and the reply shows with the review |
| [63](0063-review-rules-are-checked-by-the-stay-reviews-aggregate-and-a-published-review-is-reported-to-moderation.md) | The review rules are checked by the StayReviews aggregate, and a published review is reported in Reviews and kept by Moderation |
| [64](0064-a-search-is-sorted-by-rating-when-it-asks-and-says-which-order-it-is-in.md) | A search is sorted by rating when it asks, in Booking's search over the rating port, and says which order it is in (`X-Order`) |
| [65](0065-a-listing-is-reported-in-moderation-on-a-case-per-listing-that-asks-listings-through-a-port.md) | A listing is reported in Moderation, on a case per listing that asks Listings and Accounts through a port Moderation owns |
| [66](0066-a-moderation-case-is-kept-per-subject-and-closing-one-report-closes-the-subject-s-open-reports.md) | A moderation case is kept per subject, and closing one report closes the subject's open reports, by the administrators |
| [67](0067-an-upheld-report-is-said-once-per-subject-and-each-context-changes-what-it-keeps.md) | An upheld report is said once per subject as ReportUpheld, and each context changes what it keeps in its own words; Listings asks Accounts who the administrators are |
| [68](0068-a-suspended-account-signs-in-no-more-and-its-tokens-stand-behind-a-session-epoch.md) | A suspended account signs in no more, and each token stands behind the session epoch it was issued at |
| [69](0069-a-platform-cancelled-stay-owes-its-traveller-one-notice-kept-per-kind.md) | A stay the platform cancelled owes its traveller one notice, and Notifications keeps one notice per kind for a booking |
| [70](0070-every-administrator-decision-is-one-audit-entry-kept-by-backoffice.md) | Every administrator decision is one audit entry, kept by Backoffice and never changed |
| [71](0071-a-suspicious-account-is-flagged-by-moderation-from-the-facts-it-receives-once-a-kind-a-day.md) | A suspicious account is flagged by Moderation from the facts it receives, once of a kind a day, and the flag decides nothing |
| [72](0072-a-host-sets-the-bank-details-they-are-paid-on-directly-and-the-traveller-of-a-due-booking-reads-them.md) | A host sets the bank details they are paid on directly, and the traveller of a due booking reads them with a recent change flagged |
| [73](0073-a-listing-is-verified-by-an-administrator-and-a-change-of-its-address-undoes-it.md) | A listing is verified by an administrator, and a change of its address undoes the verification |
| [74](0074-a-claim-after-a-stay-is-opened-answered-and-decided-in-support.md) | A claim after a stay is opened, answered and decided in Support, and its decision is one audit entry |
| [75](0075-a-claim-decided-for-the-traveller-with-an-amount-is-refunded-by-payments.md) | A claim decided for the traveller with an amount is refunded by Payments, never more than is still refundable |
| [76](0076-a-proof-of-a-direct-transfer-holds-the-lapse-while-the-host-side-checks-it.md) | A proof of a direct transfer holds the lapse while the host side checks it, and never verifies a payment |
| [78](0078-an-email-is-verified-with-a-code-the-account-keeps-and-counts-its-wrong-tries.md) | An email is verified with a code the account keeps, and its wrong codes are counted |
| [79](0079-two-factor-sign-in-keeps-the-last-step-used-and-signs-in-as-a-command.md) | Two-factor sign-in keeps the last step used on the account, and signing in is a command that answers the account |
| [82](0082-donations-are-a-context-beside-the-booking-money-that-payments-pays-through-the-provider.md) | Donations are a new context, Sustainability, beside the booking money, that Payments pays through the provider |
| [84](0084-a-payment-costs-month-reads-the-provider-successes-and-the-direct-declarations-kept-at-the-clock.md) | A month's payment costs are read from the provider's successes and the direct declarations, both kept at OpenStay's clock |
| [89](0089-a-card-fee-is-a-line-of-the-quote-where-an-administrator-says-the-law-allows-it.md) | A card fee is a line of the quote where an administrator says the law allows it: Regulations holds the countries, Pricing states the line from the provider's schedule through ports it owns, and it is never refunded |
| [90](0090-a-city-sets-its-tourist-tax-as-a-rule-the-quote-applies-in-place-of-the-host-s-figure.md) | A city sets its tourist tax as a rule the quote applies in place of the host's figure: Regulations holds the rule, Pricing computes the line and Listings shows it through ports they own |
