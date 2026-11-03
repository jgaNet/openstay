# Architecture decision records

Short notes on the choices a newcomer is most likely to question. Each one says what was decided,
why, what it costs, and when to revisit it.

| # | Decision |
|---|---|
| [1](0001-four-contexts-for-the-pilot.md) | Four contexts for the pilot, and how they relate |
| [2](0002-accounts-on-sqlite-with-tracked-sign-up.md) | Accounts on SQLite: sign-up tracked, sign-in a token, operations at /v1/operations |
| [3](0003-listings-asks-accounts-for-hosts-through-a-port.md) | Listings asks Accounts who is a host through a port; a listing is published again and keeps its first publication |
| [4](0004-search-reads-published-listings-through-a-port.md) | Search asks Listings for the published listings through a port Booking owns, and keeps the order Listings answers |
| [5](0005-the-host-calendar-in-booking-and-the-stay-limits-in-listings.md) | The host's calendar lives in Booking, one per listing; the stay limits are a term of the listing, read through ListingTerms |
| [6](0006-quotes-in-booking-with-the-tourist-tax-as-a-listing-term.md) | A quote lives in Booking, the tourist tax is a term of the listing, and Booking asks Accounts who is a traveller through a port |
| [7](0007-bookings-take-their-nights-in-the-calendar-behind-a-traveller-s-key.md) | A booking is its own aggregate; the calendar takes its nights in the same transaction; a traveller's key answers the booking it made |
| [8](0008-request-to-book-holds-the-nights-until-the-host-decides.md) | A listing chooses how its bookings are confirmed; a request holds its nights until its host decides or its time is up, and a sweep expires it |
| [9](0009-a-cancelled-booking-says-what-is-owed-under-its-policy.md) | A confirmed booking is cancelled by its traveller or its host, once; it says what is owed back under the policy it was made with, and nothing is refunded yet |
| [10](0010-a-booking-keeps-its-history-and-shares-contacts-once-confirmed.md) | A booking keeps each change of its state with who made it and when, and its two parties read each other's email once it was confirmed |
| [11](0011-a-host-is-told-of-each-booking-through-an-outside-service-until-it-accepts.md) | Notifications owes each host a notice of each new booking and request from Booking's integration events, and sends it until the outside service accepts it, once |
| [12](0012-the-relay-acknowledges-once-reactions-committed.md) | The outbox relay acknowledges an entry once its reactions have committed |
| [13](0013-the-j3-session-no-new-context.md) | The second series of features needs no new context |
| [14](0014-a-booking-owes-its-host-one-notice.md) | A booking owes its host one notice, however often the fact arrives |
| [15](0015-amenities-and-house-rules-are-terms-of-the-listing-kept-as-accepted.md) | Amenities and house rules are terms of the listing; a quote copies them through ListingTerms and a booking copies them from its quote |
| [16](0016-search-filters-are-asked-of-listings-through-listing-terms.md) | A search's filters are asked of Listings through ListingTerms; the amenity list is refused by Listings' own domain, and an empty filter filters nothing |
| [17](0017-favourites-are-one-list-per-traveller-in-listings.md) | Favourites are one list per traveller in Listings, saving only a published listing; the list is read through a join with the listings, so it shows each one as it is now |
| [18](0018-a-listing-is-placed-on-the-map-and-a-search-finds-an-area.md) | A listing is placed on the map by its host, and a search finds the listings inside an area through ListingTerms; a search names a city, an area or both |
| [19](0019-seasonal-prices-live-on-the-listing-and-a-quote-sums-each-night.md) | Seasonal prices are part of a listing's terms, replaced night by night; ListingTerms answers each night's price and a quote sums them |
| [20](0020-discounts-are-terms-of-the-listing-and-a-quote-takes-the-longer-stay.md) | Discounts are terms of the listing, weekly and monthly, read through ListingTerms; a quote takes the discount of the stay's length off its nights, as one line for the host |
| [21](0021-the-booking-window-is-a-term-of-the-listing-and-a-quote-refuses-a-stay-outside-it.md) | The booking window is a term of the listing, read through ListingTerms; a quote and a search refuse a stay with too little or too much notice, judged at the time the quote is given |
| [22](0022-the-days-a-stay-starts-and-ends-on-are-terms-of-the-listing-and-a-quote-refuses-the-others.md) | The days of the week a stay may start on and end on are terms of the listing, read through ListingTerms; a quote and a search refuse a stay on any other day, in UTC |
| [23](0023-a-traveller-moves-a-confirmed-booking-to-other-dates-in-one-transaction.md) | A traveller moves a confirmed booking to other dates in one transaction, priced by the quote rules for those dates; the nights it held are its own, the host is not told again, and the history records a `changed` step |
| [24](0024-a-traveller-holds-nights-for-a-time-in-the-calendar-and-a-booking-uses-them-up.md) | A traveller holds the nights of a stay for a time, taken in the calendar under the hold's id and free once its time passes; a booking of theirs uses the hold up, and three running holds at most per traveller |
| [25](0025-a-host-reads-the-bookings-and-occupancy-of-all-their-listings-through-ports.md) | A host reads the bookings of all their listings over a range of nights, and each listing's occupancy, through ports Booking owns: the listings through ListingTerms, the host check through Accounts' roles |
| [27](0027-an-organisation-is-held-in-accounts-and-its-listings-move-by-listings-alone.md) | An organisation is an Accounts aggregate; Listings moves a listing into one, asking Accounts who owns it through a port, and Accounts keeps the listing ids from Listings' integration event |
| [28](0028-an-organisation-s-members-act-on-its-listings-through-a-collaborators-port-in-each-context.md) | An organisation's members are held in Accounts; Listings and Booking ask what a member may do through a Collaborators port they own, and a manager acts through an `actsForHost` fact the aggregate checks |
| [29](0029-a-booking-keeps-every-version-of-its-conditions-and-a-traveller-lists-their-quotes.md) | A booking keeps every version of its conditions as its own rows, written in its save, and a traveller lists their quotes by a query that decides validity at a time |
| [30](0030-the-j4-session-payments-and-pricing.md) | Money becomes a context, and pricing will |
| [31](0031-a-host-opens-a-payout-account-with-the-provider-and-only-the-provider-enables-it.md) | A host opens a payout account with the provider, and only the provider enables it |
| [32](0032-a-confirmed-booking-is-paid-through-the-provider-and-the-provider-says-so.md) | A confirmed booking is paid through the provider, and the provider says so |
| [33](0033-a-payment-the-provider-holds-for-action-waits-at-its-action-url.md) | A payment the provider holds for the traveller's action waits at its action url, until the provider says it succeeded or failed |
| [34](0034-an-unpaid-booking-lapses-and-a-payment-that-follows-is-refunded.md) | A confirmed booking nobody pays by its deadline lapses with nobody acting, and a payment that follows it is refunded, asked again until the provider accepts |
| [35](0035-a-cancelled-booking-is-refunded-what-its-cancellation-says-is-refundable.md) | A cancelled booking is refunded what its cancellation says is refundable, through the provider: owed until it is asked, pending while the provider works on it, refunded once it says so |
| [37](0037-a-host-is-paid-what-the-stay-earned-once-through-the-provider.md) | A host is paid what the stay earned, once, through the provider: a payout per booking, kept once the provider accepts it, and waiting for the host's enabled account; the check-in and the host ride on Booking's integration events |
| [36](0036-a-host-refunds-part-of-a-paid-booking-and-the-listing-says-who-may.md) | A host refunds part of a paid booking through the provider, never more than was paid; Listings says who may refund it, through a port Payments owns |
| [38](0038-a-failed-payout-is-owed-again-and-never-paid-twice.md) | A payout the provider fails is `failed`, never paid, and the booking is owed a new payout at the next sweep: one live payout per booking, enforced by the table |
| [39](0039-a-host-reads-a-ledger-of-the-money-of-their-bookings-written-by-the-provider-s-words.md) | A host reads a ledger of the money of their bookings, written by the provider's confirmed words in the transaction that applies them: charges, fees, refunds and payouts, by day, with the balance |
| [40](0040-a-host-declares-a-booking-paid-directly-and-the-payment-never-reads-verified.md) | A host declares a booking paid directly: the payment reads `declared`, never verified, stops the lapse through Booking's paid fact, and owes no provider refund, payout or ledger line |
| [41](0041-an-administrator-reconciles-a-day-of-the-provider-s-movements-with-the-ledger.md) | An administrator reconciles a day of the provider's movements with the ledger, matched by type and reference; Accounts decides who the administrators are from ADMIN_EMAILS, through a port Payments owns |
| [42](0042-the-tourist-tax-a-paid-stay-collects-is-kept-per-city-and-month-on-the-ledger.md) | The tourist tax a paid stay collects is kept per city on the ledger, read by its check-in month, with the booking's city read once when it is confirmed |
| [43](0043-a-disputed-payment-holds-its-payout-until-the-dispute-closes.md) | A disputed payment holds its payout until the dispute closes, and a lost one takes the host's money for the booking for good; the statement shows the disputed amount, and the booking shows `disputed` and the outcome |
| [44](0044-the-application-keeps-its-state-in-postgresql-one-schema-per-context.md) | The application keeps its state in PostgreSQL: one schema per context, the outbox and an inbox in the database, every write transaction serialised across servers, and each reaction's claim on a message durable |
| [45](0045-pricing-is-a-context-and-an-extra-guest-fee-is-its-first-term.md) | Pricing is a context and the fee per extra guest is its first term; a quote adds a line for the extra guests, outside the discounts, and a listing shows the fee |
| [46](0046-last-minute-discount-is-pricing-s-second-term-and-the-quote-takes-the-largest-discount.md) | The last-minute discount is Pricing's second term; a quote takes the largest discount that applies, one line, named for it, and a listing shows the discount |
| [47](0047-promotion-codes-are-pricing-s-and-a-booking-takes-its-use-in-its-own-transaction.md) | A promotion code is Pricing's aggregate; a quote takes a code's discount when it is the largest, and a booking takes its use in its own transaction, last, behind the code's version check |
| [48](0048-each-night-s-price-is-frozen-on-the-quote-and-carried-by-the-booking.md) | Each night's price is frozen on the quote, in date order, before any discount, and the booking carries the nights of its stay, replaced on a change of dates |
| [49](0049-many-nights-are-priced-at-once-in-pricing-each-a-season-of-one-night.md) | Many nights are priced at once in Pricing's ListingPrices, all or nothing, each a season of one night that a quote and a listing's nightly prices lay over the seasons |
| [50](0050-receipts-are-numbered-from-a-counter-taken-in-the-transaction-that-stores-the-movement.md) | Receipts are numbered from one across OpenStay by a counter taken in the transaction that stores the payment or refund, never a database sequence |
| [51](0051-a-host-is-paid-once-a-week-in-one-payout-that-lists-its-bookings.md) | A host's schedule is kept on the payout account; a weekly payout pays several bookings in one payout with a reference of OpenStay's own, and each booking is a line |

The decisions behind the building blocks themselves are recorded in the reference:
https://github.com/jgaNet/clean-ddd/tree/main/docs/adr — copy the shape of one, number it, and link
it from this table and from wherever the rule is stated.
