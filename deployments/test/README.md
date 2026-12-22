# Test accounts and their listings

A traveller's side of Akoste is tested in production, on listings nobody else sees (ADR 212). `seed.mjs` makes, through the
public API like any account, a test host and a test traveller on two aliases of the support mailbox, and about a thousand
published listings held by the test host, around the chef-lieu of every département of France (`places.mjs`), overseas
included:

| Account   | Email                                | What it does                                                                       |
| --------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| Host      | `akoste+test-hote@exostic.com`       | Holds the test listings; declares a test booking paid directly                     |
| Traveller | `akoste+test-voyageur@exostic.com`   | Finds every listing, real and test; quotes, holds and books the test ones only     |

Both are listed in `TESTER_EMAILS` ([`config.env`](../k8s/production/config.env)) and marked at each start of the API; an
administrator can also mark an account (`POST /v1/admin/accounts/{id}/mark-as-tester`) or remove the mark (`…/unmark-as-tester`).

What a test account changes:

- A test host's listings exist for test accounts only: anyone else does not find them in a search, gets a 404 on their page,
  and is refused a quote, a hold or a booking as `NotFound`.
- A test account finds every listing, the real ones included, and is refused a real one by `NotATestListing`: it never books a
  real host's place.
- A test listing shows its prices, and is never paid by card (`PaymentOfATestListing`): the test host declares the booking paid
  directly. One listing in twelve is hosted for free, always on request.
- The listings vary by kind (studio, flat, house, gîte, cabin…), size, price, cancellation policy, amenities, pets and booking
  mode (instant or on request), and reuse twenty photos under the Unsplash licence, served by picsum.photos.

## Before the first run

1. **Terms in force.** An account accepts the version in force; with none published the script stops and says so.
2. **Aliases.** The mailbox must deliver `akoste+…@exostic.com` to `akoste@exostic.com`: the script asks for the 6-digit code
   each alias receives.
3. **The mark before the listings.** A listing published before its host is marked is everyone's until the mark arrives. Run
   `--accounts` first, deploy with `TESTER_EMAILS` (or mark both accounts by the admin route), then run the listings.

## Run

```bash
node deployments/test/seed.mjs --accounts      # the two accounts: signed up, verified, terms accepted
node deployments/test/seed.mjs --count 20      # a trial: the first 20 listings
node deployments/test/seed.mjs                 # all 1000; a listing already published is kept, one left half-made is finished
```

The run sends at most `TEST_REQUESTS_PER_MINUTE` requests a minute (240 by default, under the API's limit of 600 per account,
ADR 158), and waits when it is answered 429: about 20 requests a listing, so the thousand take about an hour and a half. It can be stopped
and run again at any time. The same numbers give the same listings, so a second run finds them by their title.

The passwords are generated and printed when `TEST_HOST_PASSWORD` and `TEST_TRAVELLER_PASSWORD` are not set; set them on any later
run. They go in a password manager, never in this repository. `AKOSTE_API` points the script at another server
(`http://localhost:8080/v1`), `TEST_MAILBOX` at another mailbox.
