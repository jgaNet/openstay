# Architecture decision records

Short notes on the choices a newcomer is most likely to question. Each one says what was decided,
why, what it costs, and when to revisit it.

| # | Decision |
|---|---|
| [1](0001-four-contexts-for-the-pilot.md) | Four contexts for the pilot, and how they relate |
| [2](0002-one-database-for-the-application.md) | One database for the application, and how Listings asks about hosts |
| [3](0003-search-reads-listings-through-a-port.md) | Search reads the published listings through a port Booking owns |
| [4](0004-the-calendar-and-the-stay-limits.md) | The calendar and the stay limits: where they live, and how search keeps to them |
| [5](0005-quotes-and-the-tourist-tax.md) | Quotes and the tourist tax: where they live, and how a traveller's quote is frozen |
| [6](0006-booking-and-the-nights-it-takes.md) | Booking and the nights it takes: where they live, and how a night is never booked twice |
| [7](0007-requests-and-the-nights-they-hold.md) | Requests and the nights they hold: where the mode and the request live, and how a night comes back |
| [8](0008-cancelling-a-booking.md) | Cancelling a booking: where the refund is worked out, and how it stays owed |
| [9](0009-the-booking-history-and-contact-details.md) | The booking history and contact details: where they live, and who sees whose email |
| [11](0011-the-relay-acknowledges-once-reactions-committed.md) | The outbox relay acknowledges an entry once its reactions have committed |
| [12](0012-the-j3-session-no-new-context.md) | The second series of features needs no new context |
| [13](0013-search-filters-narrow-the-listings-at-the-port.md) | Search filters narrow the listings at the port, and the amenity list is shared |
| [14](0014-favourites-one-list-per-traveller.md) | Favourites: one list per traveller, a domain rule between two aggregates, and the routes at the root |
| [15](0015-map-search-a-place-and-an-area.md) | Map search: a place on the listing, an area on the search, the city optional |
| [16](0016-seasonal-prices-on-the-listing.md) | Seasonal prices: the seasons live on the listing, and a quote reads each night's price through the terms |
| [17](0017-discounts-on-the-listing-and-the-quote-decides.md) | Discounts for longer stays: the listing states the percentages, and a quote decides which one applies |
| [18](0018-the-booking-window.md) | The booking window: the listing states how soon and how far ahead a stay may start, and the quote and the search read today |
| [19](0019-the-arrival-days.md) | The arrival days: the listing states the weekdays a stay may start on and end on, and the quote and the search read them |
| [20](0020-changing-a-booking-dates.md) | Changing a booking's dates: one write moves the nights, a quote's rules price the new stay, and the host is not told again |
| [21](0021-holds-and-the-nights-they-hold.md) | Holds and the nights they hold: a hold is an aggregate of Booking, its nights are the calendar's, and a traveller's own hold is theirs to book |
| [22](0022-the-host-dashboard.md) | The host's dashboard: queries in Booking, the host's listings through ListingTerms, who is a host through a Hosts port |
| [23](0023-bulk-calendar-changes.md) | Changing several calendars at once: one command, one transaction over the listings named, all or nothing |
| [24](0024-organisations-and-the-listings-they-hold.md) | Organisations live in Accounts; the listings an organisation holds reach Accounts as an integration event |
| [25](0025-collaborators-and-permissions.md) | Collaborators and permissions: Accounts keeps the members, and Listings and Booking each ask through a Collaborators port |
| [26](0026-the-conditions-as-they-were-accepted.md) | The conditions as they were accepted: versions kept with the booking, and a traveller's quotes |
| [27](0027-the-j4-session-payments-and-pricing.md) | Money becomes a context, and pricing will |
| [28](0028-payout-accounts-and-the-provider-port.md) | Payout accounts, the provider behind a port Payments owns, and the webhook's signature |
| [29](0029-paying-a-booking.md) | Paying a booking: the payment due from the confirmation, the provider's word alone, and the paid fact Booking keeps |
| [30](0030-strong-authentication.md) | Strong authentication: a payment the traveller must act on at the provider, with its action url kept and answered |
| [31](0031-webhooks-as-they-come.md) | Webhooks, as they come: each applied event recorded by its id, in the transaction that applies it |
| [32](0032-unpaid-bookings-lapse.md) | Unpaid bookings lapse: a deadline kept on the booking, a sweep, and a late payment refunded whole |
| [33](0033-refunds-through-the-provider.md) | Refunds through the provider: owed, pending, refunded, asked again until the provider says it succeeded |
| [34](0034-host-refunds.md) | Host refunds: a list of refunds on the payment, never more than was paid, and Listings' standing asked through a port Payments owns |
| [35](0035-payouts-once-per-booking.md) | Payouts: one per booking, opened after the check-in once the host's account is enabled, asked of the provider until it takes it |
| [36](0036-failed-payouts-give-way.md) | Failed payouts give way to a new payout; a disabled account holds what is due |
| [37](0037-the-host-statement.md) | The host statement: a ledger written by each fact the provider confirmed, ordered by the provider's moment |
| [38](0038-direct-payment-declared-by-the-host.md) | Direct payment declared by the host: a state of the payment that is never verified, paid through no provider, and paid out and refunded through none |
| [39](0039-reconciliation-and-its-administrators.md) | Reconciliation: administrators decided by Accounts from ADMIN_EMAILS, and a day compared by pair with the provider's transactions |
| [40](0040-tourist-tax-collected.md) | Tourist tax collected: the tax on the booking events, a ledger of it per city and check-in month, and the refunds that give it back |
| [41](0041-disputes.md) | Disputes: a dispute is a state of the payment that holds its payout, closes won or lost, and a lost one is a line of the statement |
| [42](0042-postgresql-one-database-a-schema-per-context.md) | PostgreSQL: one database for the application, a schema per context, the outbox and the inbox in the platform's schema |
| [43](0043-the-extra-guest-fee.md) | The extra-guest fee: Pricing's first rule, read by Booking's quote through StayPrices and shown by Listings through its integration event |
| [44](0044-the-last-minute-discount.md) | The last-minute discount: Pricing decides which discount a stay takes, the largest only, and Listings keeps a copy to show |
| [45](0045-promotion-codes.md) | Promotion codes: Pricing owns them, a quote keeps its code, and a booking takes one use behind the code's version |
| [46](0046-nightly-prices-on-the-quote.md) | Nightly prices on the quote and the booking: the quote keeps the price of each night it priced, a change of dates shows the new stay's nights |
| [47](0047-bulk-nightly-prices.md) | Bulk nightly prices: Pricing decides the nights, all or nothing, and Listings keeps them as seasons of one night |

The decisions behind the building blocks themselves are recorded in the reference:
https://github.com/jgaNet/clean-ddd/tree/main/docs/adr — copy the shape of one, number it, and link
it from this table and from wherever the rule is stated.
| [48](0048-weekly-payouts.md) | Weekly payouts: the schedule is on the payout account, a payout may pay several bookings |
| [49](0049-earnings-by-month.md) | Earnings by month: the statement's lines, summed per month of the year |
| [50](0050-the-traveller-export.md) | The traveller export: Accounts asks each context through a port, and the composition root builds the adapters |
| [51](0051-closing-an-account.md) | Closing an account: Accounts asks Booking whether a stay is to come, and forgets its own email and password |
