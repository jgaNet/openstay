# Test accounts and their listings

A traveller's side of Akoste is tested in production, on listings nobody else sees (ADR 212). `seed.mjs` makes, through the
public API like any account, a test host and a test traveller on two mailboxes of `exostic.com`, and the published listings
`catalogue.mjs` says, held by the test host: about a thousand around the chef-lieu of every département of France
(`places.mjs`), overseas included, then six in each town travellers go to that is not a chef-lieu (Aix-en-Provence, Arles,
Saint-Rémy, Cassis, L’Isle-sur-la-Sorgue, Gordes, Saint-Tropez, Antibes, Saint-Malo, Honfleur, Biarritz, Chamonix, Sarlat,
Amboise):

| Account   | Email                                | What it does                                                                       |
| --------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| Host      | `akoste-hote@exostic.com`            | Holds the test listings; declares a test booking paid directly                     |
| Traveller | `akoste-voyager@exostic.com`         | Finds every listing, real and test; quotes, holds and books the test ones only     |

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
  mode (instant or on request). A tourist town's six are each of another kind, every cancellation policy twice, the third hosted
  for free, so that a search there finds paid and free places to sort by price.
- Each paid listing declares a tourist tax (by the guest and the night: 1,10 € in a town, 1,50 € by the sea, 0,90 € in the
  mountains, 0,80 € in the country); a free one declares none.
- A photo fits the place: the sea on a coast, the mountains in the mountains, a street or old stones in a town, the fields in
  the country. They are photos under the Unsplash licence, served by picsum.photos, each looked at, none a landmark of another
  country.
- No listing has a review: a review follows a stay that ended, and nothing here skips that rule. Reviews come from test stays.

## Before the first run

1. **Terms in force.** An account accepts the version in force; with none published the script stops and says so.
2. **Mailboxes.** Both addresses must receive mail: the script asks for the 6-digit code each one receives.
3. **The mark before the listings.** A listing published before its host is marked is everyone's until the mark arrives. Run
   `--accounts` first, deploy with `TESTER_EMAILS` (or mark both accounts by the admin route), then run the listings.

## Run

```bash
node deployments/test/seed.mjs --accounts      # the two accounts: signed up, verified, terms accepted
node deployments/test/seed.mjs --count 20      # a trial: the first 20 listings
node deployments/test/seed.mjs                 # all of them; a listing already published is kept, one left half-made is finished
node deployments/test/seed.mjs --tourist       # only the tourist towns' listings
node deployments/test/seed.mjs --refresh       # also gives the listings already published their photo and tourist tax
```

The catalogue is only ever appended to: a listing is found again by its title, which its number decides. A town added goes at the
end of `TOURIST_TOWNS`, never between two.

## Is an account a test account?

A test account finds the test listings, anyone else finds none of them. When a search finds a single listing, or none in a town
the catalogue covers (Avignon, Aix-en-Provence), check the account first: its address is in `TESTER_EMAILS`, marked at each start,
or an administrator marks it (`POST /v1/admin/accounts/{id}/mark-as-tester`), which ends in `ERROR` named `AccountIsTester` when
it already is one. Then check the run: `--count` makes the first listings only.

The run sends at most `TEST_REQUESTS_PER_MINUTE` requests a minute (240 by default, under the API's limit of 600 per account,
ADR 158), and waits when it is answered 429: about 20 requests a listing, so the thousand take about an hour and a half. It can be stopped
and run again at any time. The same numbers give the same listings, so a second run finds them by their title.

The passwords are generated and printed when `TEST_HOST_PASSWORD` and `TEST_TRAVELLER_PASSWORD` are not set; set them on any later
run. They go in a password manager, never in this repository. `AKOSTE_API` points the script at another server
(`http://localhost:8080/v1`), `TEST_HOST_EMAIL` and `TEST_TRAVELLER_EMAIL` at other addresses.
