# Architecture decision records

Short notes on the choices a newcomer is most likely to question. Each one says what was decided,
why, what it costs, and when to revisit it.

<!-- generated from the decision records (index); write a record, then run the conventions check with --write -->
| # | Decision |
|---|---|
| [1](0001-four-contexts-for-the-pilot.md) | Four contexts for the pilot, and how they relate |
| [2](0002-state-in-sqlite-and-tokens.md) | What the application knows is kept in SQLite, and a person proves who they are with a token |
| [3](0003-listings-asks-accounts-whether-a-host.md) | Listings asks Accounts whether an account is a host, through a port it owns |
| [4](0004-booking-searches-listings-through-a-port.md) | Booking searches the listings through a port it owns, and Listings' read model is public |
| [5](0005-booking-keeps-the-calendar-and-listings-the-stay-limits.md) | Booking keeps each listing's calendar of blocked nights, and the stay limits are a term of the listing that Booking reads |
| [6](0006-booking-quotes-from-frozen-terms-and-asks-accounts-who-travels.md) | Booking gives a quote from the listing's terms as they are then, and asks Accounts whether the caller is a traveller; the tourist tax is a term of the listing |
| [7](0007-a-booking-is-its-own-aggregate-and-the-calendar-keeps-which-booking-took-which-night.md) | A booking is its own aggregate; the calendar keeps which booking took which night; the booking and the nights are one transaction |
| [8](0008-requests-hold-their-nights-until-decided.md) | A request holds its nights until its host decides or its time runs out; the calendar frees them by time, and a sweep records the expiry |
| [9](0009-a-confirmed-booking-is-cancelled-once-and-what-it-owes-is-owed-not-refunded.md) | A confirmed booking is cancelled once, by its traveller or its host; the booking decides what is owed back, the calendar frees its nights, and a refund stays owed until payments exist |
| [10](0010-a-booking-keeps-its-history-and-reads-contacts-from-accounts.md) | A booking keeps its history, and reads each party's contact from Accounts once it is confirmed |
| [11](0011-a-relay-marks-a-fact-published-once-its-reactions-have-finished.md) | A relay marks a fact published once its reactions have finished |
| [12](0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md) | A booking owes its host one notice, sent until an outside service accepts it |
| [13](0013-the-relay-acknowledges-once-reactions-committed.md) | The outbox relay acknowledges an entry once its reactions have committed |
| [14](0014-the-j3-session-no-new-context.md) | The second series of features needs no new context |
| [15](0015-search-filters-narrow-the-port-and-the-amenities-are-shared-vocabulary.md) | A search's filters narrow the port's answer, and the amenities are shared vocabulary |
| [16](0016-listings-mounts-its-routes-from-the-root.md) | Listings mounts its routes from the root, with full paths, as Booking does |
| [17](0017-a-listing-is-placed-and-a-search-takes-an-area-the-port-answers-the-box.md) | A listing is placed by its host, and a search takes an area: the port answers the candidates in the box |
| [18](0018-a-season-prices-each-night-and-a-quote-reads-the-nights-through-the-terms-port.md) | A season prices each night, and a quote reads the price of each night through the terms port |
| [19](0019-a-host-declares-the-discounts-and-a-quote-computes-the-one-that-applies.md) | A host declares the weekly and monthly discounts, and a quote computes the one that applies |
| [20](0020-a-host-declares-the-booking-window-and-a-quote-and-a-search-refuse-the-stays-outside-it.md) | A host declares the booking window, and a quote and a search refuse the stays outside it |
| [21](0021-a-host-declares-the-arrival-days-and-a-quote-and-a-search-refuse-the-stays-on-other-days.md) | A host declares the arrival days, and a quote and a search refuse the stays that start or end on other days |
| [22](0022-a-traveller-moves-a-confirmed-booking-and-the-calendar-takes-the-new-nights-in-one-transaction.md) | A traveller moves a confirmed booking, and the calendar releases and takes its nights in one transaction |
| [23](0023-a-hold-takes-its-nights-for-everyone-but-its-traveller.md) | A hold takes its nights for everyone but its traveller |
| [24](0024-a-host-reads-the-bookings-and-occupancy-of-their-listings.md) | A host reads the bookings and occupancy of their listings |
| [25](0025-a-host-changes-several-listings-in-one-transaction.md) | A host blocks the nights, or sets the season, of several listings in one transaction, all or nothing |
| [26](0026-an-organisation-is-in-accounts-and-its-listings-are-asked-through-ports.md) | An organisation lives in Accounts, and it and its listings are asked of each other through ports |
| [27](0027-collaborators-are-read-when-the-command-runs.md) | Members of an organisation are Accounts' facts, and what they may do on a listing is read when the command runs |
| [28](0028-a-booking-keeps-each-version-of-its-conditions-and-a-traveller-lists-their-quotes.md) | A booking keeps each version of its conditions as a child entity, and a traveller lists their quotes with whether each is still valid |
| [29](0029-the-j4-session-payments-and-pricing.md) | Money becomes a context, and pricing will |
| [30](0030-the-routes-under-hosts-me-act-for-the-host-alone.md) | The bulk routes under `/hosts/me` act for the host alone, and a manager changes each listing through its own route |
| [31](0031-a-host-has-one-payout-account-and-only-the-provider-moves-it.md) | A host has one payout account, opened with the provider, and only the provider's word moves it |
| [32](0032-a-booking-owes-its-total-and-payments-holds-the-payment-due-until-the-provider-says-paid.md) | A booking owes its total, Payments holds the payment due until the provider says it is paid |
| [33](0033-a-payment-waits-for-the-traveller-s-action-and-keeps-the-page-to-act-on.md) | A payment waits for the traveller's action at the bank, and keeps the page they act on |
| [34](0034-an-unpaid-booking-lapses-and-a-late-payment-is-refunded.md) | An unpaid booking lapses by a sweep, and a payment that succeeds for it is refunded in full |
| [35](0035-a-cancelled-booking-is-refunded-what-its-cancellation-owes-back.md) | A cancelled booking is refunded what its cancellation owes back, never more than was paid |
| [36](0036-a-host-refunds-part-of-a-paid-booking-and-payments-asks-listings-who-may.md) | A host refunds part of a paid booking, and Payments asks Listings who may |
| [37](0037-a-host-is-paid-once-per-booking-when-the-stay-begins-and-the-account-is-enabled.md) | A host is paid once per booking, when the stay has begun and the host's account is enabled |
| [38](0038-a-failed-payout-gives-way-to-a-new-one-and-a-booking-has-one-live-payout.md) | A failed payout reads `failed` and gives way to a new one; a booking has one live payout at a time |
| [39](0039-a-host-reads-a-ledger-the-provider-confirmed-line-by-line.md) | A host reads a statement of the money the provider confirmed, one line per fact, and the balance up to the range's end |
| [40](0040-a-host-declares-a-payment-paid-directly-and-it-is-never-verified.md) | A host declares a payment paid directly: a state of the payment that is never verified, and that the provider never moves |
| [41](0041-an-administrator-reconciles-the-provider-with-the-ledger-and-accounts-decides-who-may.md) | An administrator reconciles a day of the provider's transactions with the ledger, and Accounts decides who an administrator is |
| [42](0042-a-host-reads-the-tourist-tax-collected-per-city-from-a-ledger-the-booking-events-carry.md) | A host reads the tourist tax collected per city and month from a ledger that the booking events carry the tax into |
| [43](0043-a-disputed-payment-holds-the-host-s-payout-and-a-lost-dispute-takes-its-amount-from-the-statement.md) | A disputed payment holds its host's payout, and a lost dispute takes the disputed amount out of the statement |
| [44](0044-the-state-is-kept-in-postgresql.md) | The state is kept in PostgreSQL, one schema per context, and a write is one at a time across every server that shares the database |
| [45](0045-pricing-becomes-a-context-and-a-stay-is-priced-through-it.md) | Pricing becomes a context: the prices move from Listings, and a stay's price lines come from Pricing |
| [46](0046-a-host-declares-a-last-minute-discount-and-a-stay-takes-the-largest-one-only.md) | A host declares a last-minute discount, and a stay takes the largest discount it could take, alone |
| [47](0047-a-host-gives-promotion-codes-and-a-booking-takes-a-use-in-its-own-transaction.md) | A host gives promotion codes, a quote applies one as a candidate for the largest discount, and a booking takes a use in a transaction of Pricing's own |
| [48](0048-a-quote-keeps-the-price-of-each-night-and-a-booking-keeps-the-nights-of-its-quote.md) | A quote keeps the price of each night it priced, and a booking keeps the nights of the quote it was made from |
| [49](0049-a-host-is-paid-daily-or-weekly-and-a-weekly-payout-pays-several-bookings.md) | A host is paid per booking or once a week, and a weekly payout pays several bookings under a reference of its own |
| [50](0050-a-host-reads-earnings-by-month-from-the-ledger-and-a-lost-dispute-counts-as-refunded.md) | A host reads their earnings by month from the statement ledger, and a lost dispute counts with the refunds |
| [51](0051-a-traveller-exports-their-data-and-accounts-assembles-it-through-ports.md) | A traveller exports their data, and Accounts assembles it through ports it owns |
| [52](0052-a-closed-account-keeps-its-row-without-its-email-and-asks-booking-for-stays-to-come.md) | A closed account keeps its row without its email and password, and Accounts asks Booking for the stays to come |
| [53](0053-who-reaches-a-command-is-said-once-and-the-transport-refuses-at-once.md) | Who reaches a command is said once, on its handler, and the transport refuses a missing caller at once |
| [54](0054-conversations-are-a-new-context-messaging-that-asks-listings-and-booking-through-ports.md) | Conversations are a new context, Messaging, that asks Listings and Booking through ports it owns |
| [55](0055-contact-details-are-held-back-in-a-view-until-a-stay-is-paid-messaging-asks-booking-through-a-port.md) | Contact details are held back in a view until a stay is paid; Messaging asks Booking through a port |
| [56](0056-attachments-are-the-conversation-s-uploads-and-their-bytes-sit-behind-a-port-Messaging-owns.md) | Attachments are the conversation's uploads, and their bytes sit behind a port Messaging owns |
| [57](0057-a-message-notice-is-owed-once-per-window-and-kept-by-notifications.md) | A message is announced by Messaging, and Notifications keeps the window that says how often a conversation's party is told |
| [58](0058-a-message-is-reported-in-messaging-and-moderation-keeps-the-report.md) | A message is reported in Messaging, hidden from its reporter there, and Moderation keeps the report for the administrators |
| [59](0059-a-stay-is-reviewed-once-by-its-traveller-in-a-new-context-that-asks-booking-through-a-port.md) | A stay is reviewed once by its traveller in a new context, Reviews, that asks Booking through a port; OpenStay's date is a clock every context is given |
| [60](0060-the-host-reviews-the-guest-in-reviews-and-the-two-reviews-of-a-stay-are-published-together.md) | The host reviews the guest in Reviews; the two reviews of a stay are one aggregate per booking, published together |
| [61](0061-a-listing-and-a-host-are-rated-by-reviews-read-side-and-searches-ask-through-ports.md) | A listing and a host are rated from the published reviews by Reviews' read side; Listings and Booking ask through ports they own |
| [62](0062-a-host-replies-once-to-a-published-traveller-review-in-the-stay-reviews-aggregate.md) | The host replies once to a traveller's published review, on the review in the StayReviews aggregate |
| [63](0063-review-rules-are-checked-by-the-stay-reviews-aggregate-and-a-published-review-is-reported-to-moderation.md) | The review rules are checked by the StayReviews aggregate, and a published review is reported in Reviews and kept by Moderation |
| [64](0064-a-search-is-sorted-by-rating-when-it-asks-and-says-which-order-it-is-in.md) | A search is sorted by rating when it asks, in Booking's search over the rating port, and says which order it is in |
| [65](0065-a-listing-is-reported-in-moderation-on-a-case-per-listing-that-asks-listings-through-a-port.md) | A listing is reported in Moderation, on a case per listing that asks Listings and Accounts through a port Moderation owns |
| [66](0066-a-moderation-case-is-kept-per-subject-and-closing-one-report-closes-the-subject-s-open-reports.md) | A moderation case is kept per subject, and closing one report closes the subject's open reports |
| [67](0067-an-upheld-report-is-said-once-per-subject-and-each-context-changes-what-it-keeps.md) | An upheld report is said once per subject, and each context changes what it keeps in its own words |
| [68](0068-a-suspended-account-signs-in-no-more-and-its-tokens-stand-behind-a-session-epoch.md) | A suspended account signs in no more, and each token stands behind the session epoch it was issued at |
| [69](0069-a-platform-cancelled-stay-owes-its-traveller-one-notice-kept-per-kind.md) | A stay the platform cancelled owes its traveller one notice, and Notifications keeps one notice per kind for a booking |
| [70](0070-every-administrator-decision-is-one-audit-entry-kept-by-backoffice.md) | Every administrator decision is one audit entry, kept by Backoffice and never changed |
| [71](0071-a-suspicious-account-is-flagged-by-moderation-from-the-facts-it-receives-once-a-kind-a-day.md) | A suspicious account is flagged by Moderation from the facts it receives, once of a kind a day, and the flag decides nothing |
| [72](0072-a-host-sets-the-bank-details-they-are-paid-on-directly-and-the-traveller-of-a-due-booking-reads-them.md) | A host sets the bank details they are paid on directly, and the traveller of a due booking reads them with a recent change flagged |
| [73](0073-a-listing-is-verified-by-an-administrator-and-a-change-of-its-address-undoes-it.md) | A listing is verified by an administrator, and a change of its address undoes the verification |
| [74](0074-a-claim-after-a-stay-is-opened-answered-and-decided-in-support.md) | A claim after a stay is opened, answered and decided in Support, and its decision is one audit entry |
| [75](0075-a-claim-decided-for-the-traveller-with-an-amount-is-refunded-by-payments.md) | A claim decided for the traveller with an amount is refunded by Payments, never more than is still refundable |
| [76](0076-a-proof-of-a-direct-transfer-holds-the-lapse-while-the-host-side-checks-it.md) | A proof of a direct transfer holds the lapse while the host side checks it, and never verifies a payment |
| [77](0077-a-support-ticket-is-raised-in-support-and-its-status-follows-who-wrote-last.md) | A support ticket is raised in Support, and its status follows who wrote last |
| [78](0078-an-email-is-verified-with-a-code-the-account-keeps-and-counts-its-wrong-tries.md) | An email is verified with a code the account keeps, and its wrong codes are counted |
| [79](0079-two-factor-sign-in-keeps-the-last-step-used-and-signs-in-as-a-command.md) | Two-factor sign-in keeps the last step used on the account, and signing in is a command that answers the account |
| [80](0080-a-host-declares-its-trader-information-in-accounts-and-a-listing-shows-its-host-s.md) | A host declares its trader information in Accounts, and a listing shows its host's as it is now |
| [81](0081-city-registration-rules-are-a-new-context-that-listings-asks-through-a-port.md) | City registration rules are a new context, Regulations, that Listings asks through a port it owns |
| [82](0082-donations-are-a-context-beside-the-booking-money-that-payments-pays-through-the-provider.md) | Donations are a new context, Sustainability, beside the booking money, that Payments pays through the provider |
| [83](0083-transparency-is-read-by-sustainability-from-the-read-models-of-booking-payments-and-accounts.md) | Transparency is read by Sustainability from the read models of Booking, Payments and Accounts, and a month's running costs are an audit entry |
| [84](0084-a-payment-costs-month-reads-the-provider-successes-and-the-direct-declarations-kept-at-the-clock.md) | A month's payment costs are read from the provider's successes and the direct declarations, both kept at OpenStay's clock |
| [85](0085-the-language-of-an-account-is-accounts-fact-and-each-notice-keeps-the-language-it-was-owed-in.md) | An account's language is Accounts' fact, and each notice keeps the language of its recipient as it was when the notice was owed |
| [86](0086-money-has-a-currency-in-the-shared-kernel-and-every-amount-of-a-stay-stays-in-the-listings.md) | Money has a currency in the shared kernel, and every amount of a stay stays in its listing's |
| [87](0087-indicative-prices-are-pricing-s-rates-read-by-booking-through-a-port-and-set-by-an-administrator.md) | Indicative prices: Pricing holds the exchange rates, Booking reads them through a port, and an administrator sets them |
| [88](0088-a-host-is-paid-and-reads-each-currency-apart-and-the-ledger-keeps-the-currency-of-each-line.md) | A host is paid and reads each currency apart, and the ledger keeps the currency of each line |
| [89](0089-a-card-fee-is-a-line-of-the-quote-where-an-administrator-says-the-law-allows-it.md) | A card fee is a line of the quote where an administrator says the law allows it |
| [90](0090-a-city-sets-its-tourist-tax-as-a-rule-the-quote-applies-in-place-of-the-host-s-figure.md) | A city sets its tourist tax as a rule the quote applies in place of the host's figure |
| [91](0091-a-city-keeps-its-tourist-tax-rules-by-day-and-each-night-is-taxed-by-the-rule-in-force-on-it.md) | A city keeps its tourist tax rules by day, and each night is taxed by the rule in force on it |
| [92](0092-a-city-caps-the-nights-a-listing-is-let-in-a-year.md) | A city caps the nights a listing may be let in a year, and a booking that would pass it is refused |
| [93](0093-a-host-reads-a-yearly-report-of-what-hosts-earned-and-payments-asks-booking-listings-and-pricing-through-ports.md) | The yearly report on hosts is Payments' query, and it asks Booking, Listings and Pricing through ports it owns |
| [94](0094-a-listing-s-calendar-follows-outside-calendars-its-imported-nights-kept-apart-from-the-host-s.md) | A listing's calendar follows outside calendars, its imported nights kept apart from the host's |
| [95](0095-an-imported-event-on-booked-nights-leaves-the-booking-standing-and-the-host-is-told-once.md) | An imported event on booked nights leaves the booking standing, and the host is told once |
| [96](0096-the-terms-are-accounts-fact-and-booking-and-listings-ask-through-ports.md) | The terms are Accounts' fact, and Booking and Listings ask through ports whether the caller accepted them |
| [97](0097-the-operations-dashboard-is-backoffice-s-and-asks-each-context-for-its-count-through-a-port.md) | The operations dashboard is Backoffice's, and asks each context for its count through a port it owns |
| [98](0098-pausing-payouts-is-a-fact-in-payments-store-read-by-the-sweep-in-its-transaction.md) | Pausing payouts is a fact in Payments' store, read by the payout sweep in its own transaction |
| [99](0099-the-mcp-server-is-a-transport-built-from-the-same-modules-as-http.md) | The MCP server is a transport, built from the same modules as HTTP |
| [100](0100-an-engaging-operation-runs-on-an-approval-bound-to-its-intention.md) | An engaging operation runs on an approval bound to its intention |
| [101](0101-an-operation-s-exposure-on-a-channel-is-declared-as-data.md) | An operation's exposure on a channel is declared as data, and what is derived is never redeclared |
| [102](0102-a-stay-s-price-is-read-by-anyone-a-quote-is-a-signed-in-traveller-s-intention.md) | A stay's price is read by anyone; a quote is a signed-in traveller's intention |
| [103](0103-openstay-is-an-oauth-resource-server-and-the-authorization-server-is-external.md) | OpenStay is an OAuth 2.1 resource server, and the authorization server is external |
| [104](0104-an-agent-acts-under-a-delegation-the-person-grants-reads-and-revokes.md) | An agent acts under a delegation the person grants, reads and revokes, held by scopes at the transport |
| [105](0105-the-mcp-server-is-also-served-over-streamable-http-stateless-beside-the-api.md) | The MCP server is also served over Streamable HTTP, stateless, beside the API |
| [106](0106-a-sensitive-document-is-kept-no-longer-than-the-decision-it-serves.md) | A sensitive document is kept no longer than the decision it serves: a listing's verification documents are discarded at the decision |
| [107](0107-the-direct-transfer-is-offered-on-a-verified-listing-only.md) | The direct transfer is offered on a verified listing only: Payments asks Listings through a port it owns, and the refusal says no more |
| [108](0108-the-photos-of-a-listing-are-kept-in-a-bucket-and-read-under-a-stable-public-address.md) | The photos of a listing are kept in a bucket in Europe and read under a stable public address: two ways in, one behaviour, a reaction that removes, and a refusal by name without a bucket |
| [109](0109-hotels-are-a-new-context-built-on-the-listing-made-for-one-home.md) | Hotels are a new context built on the listing made for one home: a unit is an ordinary listing, a room type is what is searched, and Hotels allots a free unit to the dates |
| [110](0110-asking-the-persons-approval-is-an-act-on-the-account-under-profile-write.md) | Asking the person's approval is an act on the account, under `profile:write` |
| [111](0111-the-execution-context-names-the-client-acting-for-the-caller.md) | The execution context names the client acting for the caller |
| [112](0112-an-agent-starts-a-payment-on-the-persons-approval-and-the-person-pays-at-the-provider.md) | An agent starts a payment on the person's approval; the person pays at the provider |
| [113](0113-openstay-is-a-plugin-of-the-assistants-directories-and-the-catalogue-says-so-as-data.md) | OpenStay is a plugin of the assistants' directories, and the catalogue says so as data |
| [114](0114-the-plugin-package-lives-in-the-repository-and-is-held-to-the-catalogue.md) | The plugin package lives in the repository and is held to the catalogue |
| [115](0115-a-home-is-placed-to-within-a-hundred-metres-a-hotel-exactly.md) | A home is placed to within a hundred metres, a hotel exactly: the public read of a listing's point is moved from it, the same way every time, and says by how much |
| [116](0116-asking-the-persons-approval-needs-the-scope-of-the-operation-approved.md) | Asking the person's approval needs the scope of the operation approved, not `profile:write` |
| [117](0117-an-administrators-decisions-over-mcp-run-on-their-approval-and-never-read-the-documents.md) | An administrator's decisions over MCP run on their approval, under `moderation:*`, and the assistant never reads the documents |
| [118](0118-a-card-payment-is-paid-out-once-the-arrival-is-settled.md) | A card payment is paid out once the arrival is settled, and an undecided claim holds it |
| [119](0119-an-approved-operation-runs-when-the-person-approves-it.md) | An approved operation runs when the person approves it: Accounts announces the grant, the context that owns the operation runs it with the arguments the approval carries, and settles the approval with its outcome |
| [120](0120-an-accepted-request-gives-its-traveller-a-day-to-pay-and-tells-them.md) | An accepted request gives its traveller a day to pay, and tells them |
| [121](0121-a-card-payment-is-confirmed-to-its-traveller-and-its-host-is-told-when-the-payout-is-released.md) | A card payment is confirmed to its traveller, and its host is told when the payout is released at the latest |
| [122](0122-a-listing-is-described-by-settings-from-a-closed-list-and-searched-by-them.md) | A listing is described by settings from a closed list, and searched by them |
| [123](0123-a-write-transaction-takes-its-lock-in-the-statement-that-opens-it.md) | A write transaction takes its lock in the statement that opens it |
| [124](0124-a-host-proposes-a-setting-and-an-administrator-decides-it-once.md) | A host proposes a setting the list lacks, and an administrator decides it once for every listing |
| [125](0125-an-administrator-may-act-as-any-account-for-an-hour-with-a-reason.md) | An administrator may act as any account, for an hour, with a reason: the account is told, every act is recorded as the administrator's |
| [126](0126-a-hotel-is-translated-by-its-establishment-and-its-types.md) | A hotel's texts are translated by its establishment and its types; the reader's language is chosen by one rule |
| [127](0127-a-notice-email-is-sent-in-text-and-in-the-sites-design.md) | A notice's email is sent in plain text and in the site's design, both from one content |
| [128](0128-a-forgotten-password-is-reset-through-a-link-sent-by-email.md) | A forgotten password is reset through a link sent by email |
| [129](0129-the-site-is-an-installable-app-and-four-notices-are-pushed.md) | The site is an installable app, and four notices are pushed to the devices an account turns on |
| [130](0130-a-host-adds-photos-through-an-upload-link-or-a-file-the-assistant-passes.md) | A host adds photos through an upload link, or a file the assistant passes |
| [131](0131-the-installed-site-shows-my-bookings-offline.md) | The installed site shows my bookings offline, and an offline page for the rest |
| [132](0132-an-assistant-imports-several-photos-at-once-and-a-retry-adds-nothing.md) | An assistant imports several photos at once, each answered on its own, normalised with sharp, and a retry adds nothing |
| [133](0133-an-administrator-writes-to-any-account-or-group-as-the-openstay-team.md) | An administrator writes to any account or group of accounts, as the OpenStay team |
| [134](0134-chatgpt-is-handed-the-photo-tools-as-its-scan-reads-them.md) | ChatGPT is handed the photo tools as its scan reads them, and a deployment is checked as ChatGPT discovers it |
| [135](0135-a-listing-is-previewed-in-an-mcp-apps-view.md) | A listing is previewed in an MCP Apps view, a presentation adapter over the same read |
| [136](0136-the-site-has-a-page-for-every-listing-the-search-shows.md) | The site has a page for every listing the search shows, written from the API every hour |
| [137](0137-openstay-is-its-own-authorization-server.md) | OpenStay is its own authorization server, and an assistant is signed in with the account's password and second factor |
| [138](0138-a-revoked-assistant-is-granted-anew-by-the-persons-consent.md) | A revoked assistant is granted anew by the person's consent, and the tokens of before stay refused |
| [139](0139-a-monthly-donation-is-a-provider-subscription-and-each-month-paid-is-a-donation.md) | A monthly donation is a subscription at the provider, each month paid is a donation, and a lapse is told to its donor |
| [140](0140-a-stay-paid-out-is-no-longer-cancelled-or-refunded-by-its-host.md) | A stay whose arrival is settled is no longer cancelled, and a booking paid out is no longer refunded by its host |
| [141](0141-a-payment-started-before-a-move-owes-back-a-lower-total.md) | A payment started before a move reached Payments owes back what a lower total no longer costs |
| [142](0142-running-an-operation-on-an-approval-is-a-mechanism-of-the-shared-kernel.md) | Running an operation on an approval is a mechanism of the shared kernel; the port, the adapter and the refusals stay each context's |
| [143](0143-the-contract-is-brought-to-clean-ddd-3-2-and-the-one-clock-is-held-by-the-linter.md) | The contract is brought to clean-ddd 3.2, and OpenStay's one clock is held by the linter |
| [144](0144-a-free-listing-has-no-price-and-a-free-stay-owes-nothing.md) | A free listing has no price, and a free stay owes nothing |
| [145](0145-a-traveller-has-a-passport-shown-to-the-hosts-they-ask.md) | A traveller has a passport, shown to the hosts they ask to stay with and to nobody else, and it keeps no identity document |
| [146](0146-a-host-gives-the-guest-an-appreciation-shown-on-the-stamp-of-the-stay.md) | A host gives the guest an appreciation, from a closed list, shown on the stamp of the stay |
| [147](0147-a-pending-payout-account-is-read-with-a-new-onboarding-link-and-is-enabled-by-its-transfers.md) | A pending payout account is read with a new onboarding link, and is enabled once it may receive transfers |
| [148](0148-a-host-completes-and-manages-the-payout-account-in-openstay-s-payouts-page.md) | A host completes and manages the payout account in OpenStay's Payouts page, with the provider's embedded components |
| [149](0149-a-traveller-asks-the-host-for-the-invoice-of-a-paid-stay.md) | A traveller asks the host for the invoice of a paid stay; it is issued in the host's name and never changes |
| [150](0150-a-host-lets-an-event-venue-by-the-day-on-request-with-a-deposit-held.md) | A host lets an event venue by the day, on request, with a deposit held on the renter's card |
| [151](0151-hotels-are-sold-through-their-channel-manager-by-a-distribution-context.md) | Hotels are sold through the channel manager they already use, by a Distribution context |
| [152](0152-a-stripe-payout-account-asks-card-payments-beside-transfers.md) | A Stripe payout account asks card payments beside transfers, and still never takes a payment itself |
| [153](0153-each-administrator-is-told-when-an-account-writes-to-the-team.md) | Each administrator is told when an account writes to the team, and reads the team's conversations in the messages page |
| [154](0154-a-moderation-decision-is-explained-to-the-people-it-concerns-and-can-be-appealed.md) | A moderation decision is explained to the people it concerns, and can be appealed |
| [155](0155-an-account-proves-itself-again-and-its-sessions-end.md) | An account proves itself again to change what protects it, its sessions end with it, and an administrator is a verified address |
| [156](0156-money-and-channel-guards-of-the-december-audit.md) | Money and channel guards of the December audit |
| [157](0157-every-address-a-person-gives-is-fetched-through-one-guarded-fetch-and-every-photo-is-written-again.md) | Every address a person gives is fetched through one guarded fetch of the building blocks, and every listing photo is written again |
| [158](0158-the-transport-limits-requests-and-hardens-what-it-answers.md) | The transport limits requests, hardens what it answers, builds the MCP catalogue once and runs STDIO without background work |
| [159](0159-the-counters-held-against-guessing-are-kept-in-the-database.md) | The counters held against guessing and the requests' limits are kept in the database, written outside the request's transaction |
| [160](0160-the-photos-and-calendar-links-kept-before-adr-157-are-brought-to-it.md) | The photos and the calendar links kept before ADR 157 are brought to it |
| [161](0161-a-refund-made-after-the-payout-is-owed-by-the-host-and-deducted-from-their-next-payouts.md) | A refund made after the payout is owed by the host, and deducted from their next payouts |
| [162](0162-a-channex-property-is-proven-by-a-hotel-code-akoste-draws.md) | A Channex property is proven by a hotel code Akoste draws |
| [163](0163-a-booking-s-payment-deadline-is-told-to-its-host-and-its-traveller.md) | A booking's payment deadline is told to its host and its traveller |
| [164](0164-a-view-is-rendered-in-chatgpt-as-in-any-mcp-apps-host.md) | A view is rendered in ChatGPT as in any MCP Apps host |
| [165](0165-a-stay-to-pay-is-told-to-its-host-as-awaiting-its-payment-until-it-is-paid.md) | A stay to pay is told to its host as awaiting its payment until it is paid |
| [166](0166-french-keeps-its-signs-with-their-words.md) | French keeps its signs with their words |
| [167](0167-a-listing-has-a-history-each-reads-as-its-host-a-traveller-or-an-administrator.md) | A listing has a history, each reads it as its host, a traveller or an administrator |
| [168](0168-a-notification-is-shown-with-the-listing-and-the-person-it-is-about.md) | A notification is shown with the listing and the person it is about |
| [169](0169-the-emails-about-one-booking-or-one-conversation-are-one-thread.md) | The emails about one booking, or one conversation, are one thread |
| [170](0170-the-assistant-is-a-travel-advisor-that-reads-akoste-s-guide-and-proposes-the-next-step.md) | The assistant is a travel advisor that reads Akoste's guide and proposes the next step |
| [171](0171-the-transport-composes-the-assistant-s-tools-from-its-own.md) | The transport composes the assistant's tools from its own |
| [172](0172-assistants-calls-are-counted-anonymously-for-the-administrators.md) | Assistants' calls are counted anonymously, for the administrators |
| [173](0173-a-listing-is-in-a-region-by-the-postal-code-of-its-address.md) | A listing is in a region by the postal code of its address |
| [174](0174-a-search-filters-on-certainty-booking-at-once-cancellation-verification-rating.md) | A search filters on certainty: booking at once, cancellation, verification, rating |
| [175](0175-a-search-sorts-by-price-or-distance-keeps-the-deals-a-language-and-a-journey.md) | A search sorts by price or distance, and keeps the deals, a language and a journey |
| [176](0176-a-journey-by-public-transport-is-timed-by-the-timetables.md) | A journey by public transport is timed by the timetables |
| [177](0177-akoste-times-a-journey-by-train-from-the-sncf-timetable.md) | Akoste times a journey by train from the SNCF's timetable |
| [178](0178-a-journey-by-road-is-estimated-when-no-service-times-it.md) | A journey by road is estimated when no service times it |
| [179](0179-a-traveller-keeps-a-trip-shared-with-their-group-in-a-trips-context.md) | A traveller keeps a trip, shared with their group, in a Trips context |
| [180](0180-every-page-carries-the-sites-one-navigation.md) | Every page carries the site's one navigation, its header and its footer |
| [181](0181-each-context-names-its-own-commands-and-facts.md) | Each context names its own commands and facts, and the application refuses two alike |
| [182](0182-the-sweeps-run-in-the-process-that-leads.md) | The sweeps run in the one process that leads, chosen by a PostgreSQL lock |
| [183](0183-a-telling-is-tried-again-later-and-later-then-given-up.md) | A booking not told to the channel manager is told again later and later, then given up and its hosts told |
| [184](0184-each-process-relays-the-outbox-entries-it-claims.md) | Each process relays the outbox entries it claims, taken with SKIP LOCKED |
| [185](0185-french-writes-a-day-in-figures-day-month-year.md) | French writes a day in figures day, month, year, whatever the browser's language |
| [186](0186-a-stay-is-reviewed-from-its-check-out-day.md) | A stay is reviewed from its check-out day |
| [187](0187-a-trips-days-are-drawn-on-a-map-with-their-route.md) | A trip's days are drawn on a map, with their route |
| [188](0188-a-trips-now-reads-the-weather-from-a-forecast.md) | A trip's « now » reads the weather from a forecast |
| [189](0189-a-stages-outings-are-proposed-from-datatourisme.md) | A stage's outings are proposed from DATAtourisme, and the traveller chooses |
| [190](0190-a-proposal-without-a-picture-takes-one-from-wikipedia.md) | A proposal without a picture takes one from Wikipedia, credited |
| [191](0191-a-trip-has-one-route-through-all-its-stages.md) | A trip has one route through all its stages, and one map |
| [192](0192-the-sites-tests-and-the-views-hold-the-ci.md) | The site's tests and the views' tests hold the CI |
| [193](0193-a-traveller-keeps-an-agenda-of-their-own.md) | A traveller keeps an agenda of their own, beside their trips |
| [194](0194-a-pull-request-runs-the-end-to-end-tests-its-change-reaches.md) | A pull request runs the end-to-end tests its change reaches |
| [195](0195-a-persons-goal-is-kept-in-a-journeys-context-which-guides-and-books-nothing.md) | A person's goal is kept in a Journeys context, which guides and books nothing |
| [196](0196-the-journey-tools-are-offered-behind-a-switch-until-the-benchmark-decides.md) | The journey tools are offered behind a switch until the benchmark decides |
| [197](0197-the-ci-runs-its-checks-side-by-side.md) | The CI runs its checks side by side, and the end-to-end suites in three shards |
| [198](0198-each-hardening-finding-is-held-by-a-failing-test-before-its-fix.md) | Each hardening finding is held by a failing test before its fix |
| [199](0199-a-request-to-stripe-is-made-again-under-its-key-unless-stripe-is-certain-it-did-nothing.md) | A request to Stripe is made again under its key, unless Stripe is certain it did nothing |
| [200](0200-the-server-says-when-it-is-ready-and-stops-cleanly.md) | The server says when it is ready, and stops cleanly |
| [201](0201-the-database-is-backed-up-every-night-encrypted-outside-the-cluster.md) | The database is backed up every night, encrypted, outside the cluster |
| [202](0202-a-payment-asks-the-provider-before-its-transaction-opens.md) | A payment asks the provider before its transaction opens |
| [203](0203-an-approval-runs-once-and-is-recovered-when-its-operation-stopped.md) | An approval runs its operation once, is recovered when its operation stopped, and is the client's that asked |
| [204](0204-a-transaction-holds-a-connection-of-its-own.md) | A transaction holds a connection of its own |
| [205](0205-a-handler-asks-another-system-before-its-transaction-opens.md) | A handler asks another system before its transaction opens |
| [206](0206-a-request-to-the-provider-with-no-certain-answer-is-held-after-23-hours.md) | A request to the provider with no certain answer is held after 23 hours |
| [207](0207-an-agent-lists-the-tools-its-scopes-let-it-call.md) | An agent lists the tools its scopes let it call |
| [208](0208-the-instructions-hold-in-4000-characters-and-point-to-the-guide.md) | The instructions hold in 4000 characters and point to the guide |
| [209](0209-the-schema-is-applied-in-steps-each-once.md) | The schema is applied in steps, each once |
| [210](0210-journeys-is-not-built-the-benchmark-measured-no-saving.md) | Journeys is not built: the benchmark measured no saving |
| [211](0211-the-operators-watch-the-objectives-and-are-emailed-when-one-slips.md) | The operators watch the objectives and are emailed when one slips |
| [212](0212-test-accounts-see-and-book-test-listings-nobody-else-sees.md) | Test accounts see and book test listings nobody else sees |
| [213](0213-a-tool-description-holds-in-500-characters.md) | A tool description holds in 500 characters |
| [214](0214-the-write-locks-invariants-are-listed-and-measured-before-it-goes.md) | The write lock's invariants are listed and measured before it goes |
| [215](0215-a-calendar-is-written-where-it-changed.md) | A calendar is written where it changed |
| [216](0216-a-views-second-tool-is-listed-to-a-client-that-renders-views.md) | A view's second tool is listed to a client that renders views |
| [217](0217-write-transactions-lock-the-resources-they-touch.md) | Write transactions lock the resources they touch |
| [218](0218-every-rule-the-write-lock-held-has-a-lock-of-its-own.md) | Every rule the write lock held has a lock of its own |
| [219](0219-a-command-is-stored-before-it-is-accepted.md) | A command is stored before it is accepted, and run again when its process stopped |
| [220](0220-two-replicas-share-what-a-request-leaves-for-the-next.md) | Two replicas share, in PostgreSQL, what a request leaves for the next |
| [221](0221-the-processes-wake-each-other-with-listen-notify.md) | The processes wake each other with LISTEN/NOTIFY |
| [222](0222-the-integration-events-are-declared-in-the-published-language-and-the-decision-index-is-rendered.md) | The integration events are declared in the published language, and the decision index is rendered from the records |
| [223](0223-a-feature-a-client-pays-for-is-the-communitys-and-may-be-reserved-to-it-for-a-time.md) | A feature a client pays for is the community's, and may be reserved to it for a time |
| [224](0224-a-stay-is-booked-for-open-accounts-under-their-lock.md) | A stay is booked for open accounts only, read under their lock, which closing an account takes too |
| [225](0225-every-payment-path-asks-the-provider-before-its-transaction-opens.md) | Every payment path asks the provider before its transaction opens |
| [226](0226-a-view-is-served-at-its-earlier-addresses-and-chatgpt-is-told-the-sites-domain.md) | A view is served at its earlier addresses, ChatGPT is told the site's domain, and a view keeps clear of the host's controls |
| [227](0227-a-calendar-address-is-handed-out-whole.md) | A calendar's address is handed out whole |
| [228](0228-a-stage-is-moved-in-one-call-and-the-trip-follows-as-asked.md) | A stage is moved in one call, and the trip follows as asked |
| [229](0229-a-trips-legs-are-measured-or-estimated-and-say-which.md) | A trip's legs are measured or estimated, and say which |
| [230](0230-a-test-account-reads-a-trips-now-on-another-day.md) | A test account reads a trip's « now » on another day |
| [231](0231-the-site-is-rewritten-in-react-beside-itself.md) | The site is rewritten in React beside itself, and its browser tests hold both |
| [232](0232-the-assistant-s-views-are-drawn-with-the-client-s-components.md) | The assistant's views are drawn with the web client's components, and built into the one document each |
| [233](0233-what-to-do-today-looks-where-the-person-is.md) | « Que faire aujourd'hui ? » looks where the person is |
| [234](0234-the-site-is-removed-and-the-web-client-is-the-only-one.md) | The site is removed and the web client is the only one |
| [235](0235-the-app-has-a-traveller-s-space-and-a-host-s.md) | The app has a traveller's space and a host's |
| [236](0236-the-home-page-asks-three-questions.md) | The home page asks three questions |
| [237](0237-a-companion-is-invited-by-email-with-a-temporary-password.md) | A companion is invited by email, with a temporary password |
| [238](0238-a-visit-guide-is-an-aggregate-of-its-own.md) | A visit's guide is an aggregate of its own, saved whole on the traveller's word |
| [239](0239-a-traveller-walks-a-guide-at-their-own-pace.md) | A traveller walks a visit's guide at their own pace, and the assistant shows it as a player |
| [240](0240-one-repository-several-deployables-and-a-guide-told-by-the-server.md) | One repository, several deployables; a guide's narration is told by the server's own voice |
| [241](0241-a-member-is-told-when-a-guides-voice-is-ready.md) | A member is told when a guide's voice is ready |
| [242](0242-a-visits-guide-is-shared-with-the-travellers-who-keep-the-same-card.md) | A visit's guide is shared with the travellers who keep the same card |
| [243](0243-a-guide-a-reminder-and-done-for-an-agenda-entry.md) | A guide, a reminder and « Fait » for an agenda entry |
| [244](0244-the-memories-of-a-trip.md) | The memories of a trip |
| [245](0245-the-walk-mode.md) | The walk mode |
| [246](0246-the-walk-drives-the-walkers-spotify-app.md) | The walk drives the walker's own Spotify app |
| [247](0247-the-walk-draws-the-way-to-the-next-place.md) | The walk draws the way to the next place |
<!-- end generated -->

`yarn architecture adr new "<the decision>"` writes the next record, numbered, with its sections, and this table with
it; the table is rendered from each record's heading, and the conventions check refuses two records of one number
(ADR 50 of the reference). The decisions behind the building blocks themselves are recorded in the reference:
https://github.com/jgaNet/clean-ddd/tree/main/docs/adr.
