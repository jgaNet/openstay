# 211. The operators watch the objectives and are emailed when one slips

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (its PR 12, the metrics), set the
objectives (99.5 % of the requests answered, 95 % of them in under 500 ms), and chose a Prometheus in the cluster
(« Prometheus dans le cluster ») and alerts emailed through the SMTP server the API already sends with (« E-mail par le SMTP
existant »).

## Context

Akoste said how it was doing only through its logs and its probes (ADR 200). Nothing measured how long it took to answer, how often
it failed, how long a write waited for the write lock (ADR 44), how full the pool was, nor how many facts waited in the outbox,
requests to Stripe were held (ADR 206) or approved operations had stopped (ADR 203). An objective nobody measures is a wish, and a
held payment request or a stopped relay was found when someone complained.

The only alert was the backups' (ADR 201): a GitHub workflow that fails and GitHub emails the owner. The cluster is small (one
node pool, one namespace); a hosted monitoring service would send the measures out of it, and its account is one more thing to
keep.

## Decision

**The API measures, and says nothing of anyone.**
- It serves its metrics on a port of its own (`METRICS_PORT`, 9464 in the cluster), which neither its Service nor the ingress
  publishes; the API's port answers `/metrics` with a 404.
- Each request is timed by its method, its route's template (`/v1/listings/:id`, never the id) and its status; a request no
  route answers is `unmatched`. No label carries an id, an address, an amount or anything a person wrote; a test holds it.
- The database (`PostgresDatabase.observe`) says how long a write transaction waited for its connection and the write lock, and how
  long it held them; the pool says its connections, idle ones and waiters. The building blocks know no metrics library: they tell
  an observer.
- At each scrape the API counts, in the database: the outbox entries waiting, the approved operations running, the requests to the
  provider with no certain answer and those held, the calendar conflicts. A count it cannot read is counted as a failure, not
  answered as zero.
- Without `METRICS_PORT` nothing is measured nor served: the tests and a development machine run as before.

**Prometheus and Alertmanager run in the cluster, as a component.**
- `components/monitoring`, off until the owner sets `ALERT_EMAIL` and an administrator applies the access once, as the backups
  (ADR 201): a deploy never fails for it.
- One Prometheus, 15 days kept on a 5 GiB volume (never past 4 GB), about 300 MB of memory, scraping every 30 seconds each API pod,
  found through a headless Service: it needs no access to the Kubernetes API, and two copies of the API (the plan's PR 16) are two
  targets with nothing to change. It is read through `kubectl port-forward`; nothing reaches it.
- One Alertmanager emails the alerts to `ALERT_EMAIL` through the SMTP settings of `akoste-secrets`; its password stays in a file
  it reads itself. A page is sent again every 2 hours while it lasts, a ticket twice a day, and each says when it is resolved.
- The network policies let Prometheus reach the API's metrics port and the Alertmanager, and nothing else; the Alertmanager reach
  the SMTP ports outside the private ranges. The images are pinned by digest.

**The alerts follow the objectives, and the operations that need a person.**
- Availability, 99.5 %: the error budget is 0.5 % of the requests answered with a 5xx. Spent 14.4 times too fast over an hour (and
  the last 5 minutes), it is gone in two days: a page. 6 times too fast over six hours (and the last hour): a ticket. These are the
  multiwindow burn rates of the SRE workbook; a short spike that stops pages nobody.
- Latency, p95 under 500 ms over 10 minutes, for 15 minutes, while the API answers more than one request every 20 seconds: a ticket.
- The API answering no scrape for 5 minutes: a page.
- Writes waiting more than a second for the lock, the pool waited for, the outbox over 100 entries, a request to Stripe held, an
  approved operation running for 30 minutes, a count unread: tickets.
- The probes are nobody's requests, and an MCP call may wait up to a minute for a person's approval on purpose
  (`wait_for_approval`): neither counts towards an objective.
- Each alert has its tests (`rules.test.yml`): the series it fires on and those it must not; CI runs them with `promtool`.

## Consequences

- An objective that slips is an email within minutes, and the error budget says how fast; a held payment request or a stopped
  relay is said before anyone complains.
- The cluster runs two more pods and a 5 GiB volume; the deployer's Role may update them by name and create none.
- The emails go through the same SMTP server as the notices: if it is down, the alerts are not sent either. The backups' alert
  (GitHub) does not depend on it, and `AkosteApiDown` is not about it; an outside watch of the SMTP server, or a second channel,
  is the next step if that proves too weak.
- Prometheus keeps 15 days; a trend over a quarter needs a longer store, which this does not decide.
- The counts are read at each scrape, every 30 seconds per pod: five indexed `COUNT`s on small tables.
