# Deploying main to Kubernetes (OVH)

`main` deploys itself: when `ci` passes on a push to `main`, [`deploy.yml`](../../.github/workflows/deploy.yml) builds
the [`Dockerfile`](../../Dockerfile), pushes `ghcr.io/jganet/akoste:<sha>` and applies [`production/`](production)
with that tag. What runs:

| Object                     | What it is                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `Deployment/akoste-api`  | The API server, MCP over HTTP at `/mcp` included; two replicas, updated one at a time (ADR 220; the sweeps run in the replica that leads: ADR 182) |
| `PodDisruptionBudget/akoste-api` | A node drained evicts one replica at a time: one always answers (ADR 220) |
| `StatefulSet/postgres`     | PostgreSQL 16, 10 GiB volume, reached at `postgres:5432`                              |
| `Ingress/akoste-api`     | One host for the API and `/mcp`, TLS by cert-manager                                  |
| `ConfigMap/akoste-config`| [`production/config.env`](production/config.env): everything that is not a secret      |
| `NetworkPolicy/*`          | [`base/network-policies.yaml`](base/network-policies.yaml): who may talk to whom       |

## Once, before the first deploy

1. **The cluster** is the OVH Managed Kubernetes cluster in Gravelines (`https://k7xwvd.c1.gra7.k8s.ovh.net`, context
   `kubernetes-admin@exocluster`), which also serves `exostic.com`. Its kubeconfig is the one GitHub needs (step 5).
2. **ingress-nginx and cert-manager** are already on the cluster (namespace `ingress-nginx`, load balancer
   `162.19.108.123`; ClusterIssuer `letsencrypt-production`, which the ingress uses). Point your DNS `A` record at
   `162.19.108.123`.

3. **Your host.** The API is served at `api.akoste.exostic.com` and the front end is assumed at `https://akoste.exostic.com`: change them in [`production/ingress.yaml`](production/ingress.yaml)
   and [`production/config.env`](production/config.env).
4. **The secrets**, never committed:

   ```bash
   kubectl create namespace akoste
   kubectl -n akoste create secret generic akoste-postgres \
     --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 24)"
   # Auth0, payment provider, GCS, admins, ACCOUNT_TOKEN_KEY (see "Sessions and administrators")… — any variable
   # createApplication.ts reads, one KEY=value per line
   kubectl -n akoste create secret generic akoste-secrets --from-env-file=production.secrets.env
   # Pull access to the GHCR image (a token with read:packages), unless you make the package public
   kubectl -n akoste create secret docker-registry ghcr-pull \
     --docker-server=ghcr.io --docker-username=<github user> --docker-password=<token>
   ```

5. **GitHub's access.** The workflow deploys as the service account `akoste/github-deployer`. Its Role lets it change the
   objects the overlay holds, each by its name — the Deployment `akoste-api`, the StatefulSet `postgres`, their Services, the
   Ingress, the NetworkPolicies — and create the ConfigMaps kustomize names after their content; nothing else (no Secret, no
   Pod of its own, no other namespace, so not the namespace itself: it is created by hand, step 4). An object of a new kind
   or a new name is therefore created once by an administrator, as the first deploy is:

   ```bash
   kubectl apply -f deployments/k8s/access/github-deployer.yaml
   kubectl apply -k deployments/k8s/production        # once, as an administrator: what the deployer may then only change
   ```

   **What RBAC cannot hold.** Whoever may patch `deployment/akoste-api` may change its pod template: mount any Secret of the
   namespace (`akoste-secrets`, `akoste-postgres`, `ghcr-pull`, the deployer's own token), run any image or command. RBAC
   has no rule on what a pod template says; only an admission policy does. Two, both built into Kubernetes (no component to
   install), applied by an administrator of the cluster:

   - **Pod Security Admission** on the namespace, which refuses a privileged pod, a host path, a pod running as root or
     keeping capabilities. The API and PostgreSQL meet the `restricted` level; check cert-manager's solver pods do too
     (`warn` first, then `enforce`):

     ```bash
     kubectl label namespace akoste pod-security.kubernetes.io/warn=restricted pod-security.kubernetes.io/audit=restricted
     # once no warning is printed at a deploy and at a certificate's renewal:
     kubectl label namespace akoste pod-security.kubernetes.io/enforce=restricted
     ```

   - **A ValidatingAdmissionPolicy** (Kubernetes 1.30 and later) bound to the namespace and to the user
     `system:serviceaccount:akoste:github-deployer`, which refuses a Deployment or StatefulSet whose containers use another
     image than `ghcr.io/jganet/akoste@sha256:…` and `postgres:16@sha256:…`, or name a Secret other than
     `akoste-secrets`, `akoste-postgres` and `ghcr-pull`. It is not in this directory: it is a cluster's object, written and
     tested against the cluster's version by its administrator.

   Its kubeconfig (the cluster's server and CA, the account's token) is the secret `OVH_KUBECONFIG` of the GitHub
   environment `production`. Add required reviewers there if a deploy should wait for an approval.

Then push to `main`, or run the `deploy` workflow by hand.

## Payments with Stripe Connect

Set `STRIPE_SECRET_KEY` in `akoste-secrets` and Akoste pays through Stripe Connect instead of `PAYMENT_PROVIDER_URL`
(`src/Contexts/Payments/Infrastructure/StripePaymentProvider.ts`). In the Stripe dashboard (test mode first):

1. **Connect** → enable it, Express accounts: a host's payout account is one, onboarded in Akoste's Payouts page with Connect's
   embedded components (ADR 148), or on Stripe's pages from the assistant's link.
2. **Developers → Webhooks**: two endpoints, both at `https://api.akoste.exostic.com/v1/payments/webhook` (every route is under `API_PREFIX`):
   - *Your account*: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `charge.updated` (it says the payment succeeded once Stripe knows its fee, which
     it may make a little after the session completes), `checkout.session.expired`, `refund.created`, `refund.updated`,
     `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`, `transfer.created`, and for the monthly donations
     (ADR 139) `invoice.paid` and `customer.subscription.deleted`;
   - *Connected accounts*: `account.updated`.

   Create both at API version **`2024-06-20`**, the version Akoste pins on every request (`STRIPE_API_VERSION`): an
   endpoint's version is fixed when it is made, and an account opened years ago defaults to an old one whose events have
   other shapes.
3. A **restricted key** (`rk_live_…`) is enough, with: Checkout Sessions, Refunds, Transfers, Connect → Accounts, Account
   Links and Account Sessions in *Write*; Balance, Balance transactions, Charges, Disputes, PaymentIntents in *Read*.
4. Into `akoste-secrets`:

   ```env
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_WEBHOOK_SECRET=whsec_platform...,whsec_connect...
   # optional
   STRIPE_CHECKOUT_RETURN_URL=https://akoste.exostic.com/bookings/{reference}
   STRIPE_ONBOARDING_RETURN_URL=https://akoste.exostic.com/host/payouts/
   # the platform's publishable key: the Payouts page loads Stripe's embedded components with it, and gives the link without it
   STRIPE_PUBLISHABLE_KEY=pk_test_...
   STRIPE_FEE_PERCENT=1.5
   STRIPE_FEE_FIXED=25
   ```

## Emails over SMTP

With `SMTP_HOST` set, every notice (the code that verifies an email at sign-up, a booking, a message, a calendar conflict) is
sent by email, in the account's language, with a link to the site's page
(`src/Contexts/Notifications/Infrastructure/SmtpNoticeService.ts`). Into `akoste-secrets`, for OVH's mailbox:

```env
SMTP_HOST=ssl0.ovh.net
SMTP_PORT=465
SMTP_USER=akoste@exostic.com
SMTP_PASSWORD=...
MAIL_FROM=Akoste <akoste@exostic.com>
```

For mail to reach the inbox, `exostic.com` needs DKIM on (OVH manager → Emails → DKIM) beside its SPF
(`include:mx.ovh.com`). An OVH mailbox sends a few hundred emails an hour; past that, any transactional service's SMTP
(Brevo, Postmark…) takes the same five variables.

## Push notifications

With a VAPID key pair set, the four notices a person acts on at once (a new message, a booking requested, confirmed or
cancelled) are also pushed to the devices each account turned on from its account page, once their email is sent (ADR 129,
`src/Contexts/Notifications/Infrastructure/WebPushNoticePush.ts`). Without the pair nothing is pushed and the site offers no
push. Make the pair once, on any machine, with `npx web-push generate-vapid-keys`, and put both into `akoste-secrets` (the
private key is a secret: never commit it; changing it later asks every device to be turned on again):

```env
VAPID_PUBLIC_KEY=B...
VAPID_PRIVATE_KEY=...
# optional: who the push services may write to; `mailto:` MAIL_FROM's address when not set
VAPID_SUBJECT=mailto:akoste@exostic.com
```

## Demo account

`DEMO_EMAILS`, in `config.env` beside `ADMIN_EMAILS`, names the demo accounts (comma-separated emails). At each start Akoste
marks each one that is a host and not a demo account yet: every listing of the host is an example, found only by a search that
asks `example=only`, and never quoted, held or booked. An account that signs up afterwards is marked at the next start (restart
the deployment). Removing an email does not unmark its account: an administrator does, at
`POST /v1/admin/accounts/{id}/unmark-as-demo`. An email that names no account, or an account closed or not a host's, is skipped
with a log line.

```env
DEMO_EMAILS=demo@exostic.com
```

## Network policies, rate limits and the containers

[`base/network-policies.yaml`](base/network-policies.yaml) refuses every connection in the namespace that it does not allow
(ADR 158): the API is reached from `ingress-nginx` only, PostgreSQL from the API only, and the API reaches PostgreSQL, the
cluster's DNS and the internet on 80, 443, 465 and 587, never a private range (the cluster, the nodes, the metadata service).
They hold only where the cluster's network plugin enforces NetworkPolicy, as OVH's Managed Kubernetes does (Canal/Calico).
After the first deploy with them, check the site, a payment's webhook, an email and a certificate renewal still work.

The API counts requests per minute and answers `429` with `Retry-After` past its limits (ADR 158); it reads the client's
address from `X-Forwarded-For` as ingress-nginx writes it, because `TRUST_PROXY=1` in [`production/config.env`](production/config.env)
believes the one proxy in front of it. For the address to be the client's and not a node's, the ingress controller must see
it: ingress-nginx's Service with `externalTrafficPolicy: Local`, or the load balancer's PROXY protocol with `use-proxy-protocol`
in its ConfigMap. Without it every client counts as the same few addresses. The requests are counted in PostgreSQL, as the failed
sign-ins and the wrong promotion codes are (ADR 159): a restart or a deploy forgets no count, and a second replica would count in
the same rows. Each API process opens a second connection to PostgreSQL for these counts. HSTS is ingress-nginx's: it sends
`Strict-Transport-Security` on every TLS host unless its ConfigMap says `hsts: "false"`.

Both containers run as a user that is not root, with no capability and no privilege escalation; the API's root filesystem is
read-only, with an `emptyDir` at `/tmp`. Every image is pinned by its digest: `postgres:16@sha256:…` here and in CI, the
Dockerfile's `node:24-slim@sha256:…`, and the API by the digest its build pushed (the deploy workflow writes it in the
production overlay). An update of PostgreSQL or Node is then a change of these files: read the image's new digest
(`docker buildx imagetools inspect postgres:16`) and replace it in `base/`, `.github/workflows/ci.yml` and the Dockerfile.

## Sessions and administrators

The tokens the site and the API's clients hold are signed with `ACCOUNT_TOKEN_KEY` (ADR 155), a secret of 32 bytes or more in
hexadecimal, in `akoste-secrets`; without it the key the database keeps is used, so that a copy of the database is enough to
sign a token. Make one with `openssl rand -hex 32`:

```env
ACCOUNT_TOKEN_KEY=<64 hexadecimal characters>
```

A key that is not one stops the server as it starts. Changing it signs everyone out: every token signed with the old key is
refused, and each person signs in again. A token lives thirty days from when it was issued; a new password, a new email, two-factor
sign-in turned on or off, a closing, a suspension, and "sign out everywhere" on the account page end every session at once.

`ADMIN_EMAILS` names the administrators, comma-separated, and an address there makes an administrator only once its account has
verified it (and is open and not suspended). Nobody signs up, or changes their email, to an address of the list: a new
administrator signs up and verifies their address first, and the address is added to the list after. Before deploying ADR 155,
check that each listed address has an open account that verified it, or that administrator loses the administration until they
verify.

## Day to day

```bash
kubectl -n akoste logs deploy/akoste-api -f
kubectl -n akoste rollout undo deploy/akoste-api      # back to the previous image
kubectl -n akoste exec -it postgres-0 -- psql -U akoste akoste
```

Postgres runs in the cluster; until the backups below are on, it has no backup.

## Backups

Every night at 02:17 UTC the CronJob `postgres-backup` dumps the database (`pg_dump -Fc`, checked readable by `pg_restore --list`)
and sends the dump, encrypted by rclone's `crypt` remote, to an S3-compatible bucket: OVH Object Storage
([ADR 201](../../docs/adr/0201-the-database-is-backed-up-every-night-encrypted-outside-the-cluster.md)). It is a component
(`components/backup`), off until the steps below are done once; a deploy never fails for it.

**Once, to turn them on:**

1. **A bucket**, in another region than the cluster if the account allows, with a lifecycle rule that deletes objects older than
   the retention (35 days is a good start), and versioning or object lock if the account offers them.
2. **An S3 user that may only write to it** (`s3:PutObject` on the bucket, nothing else): the cluster never lists, reads nor
   deletes a backup.
3. **Two passphrases**, long and random, **kept outside the cluster** (a password manager): without them no backup can be read,
   and losing the cluster must not lose them.
4. **The Secret** (rclone obscures the passphrases; the bucket's region and endpoint are the ones OVH gives):

   ```bash
   kubectl -n akoste create secret generic akoste-backup \
     --from-literal=RCLONE_CONFIG_S3_ENDPOINT='https://s3.<region>.io.cloud.ovh.net' \
     --from-literal=RCLONE_CONFIG_S3_REGION='<region>' \
     --from-literal=RCLONE_CONFIG_S3_ACCESS_KEY_ID='<access key>' \
     --from-literal=RCLONE_CONFIG_S3_SECRET_ACCESS_KEY='<secret key>' \
     --from-literal=RCLONE_CONFIG_BACKUP_REMOTE='s3:<bucket>' \
     --from-literal=RCLONE_CONFIG_BACKUP_PASSWORD="$(rclone obscure '<passphrase 1>')" \
     --from-literal=RCLONE_CONFIG_BACKUP_PASSWORD2="$(rclone obscure '<passphrase 2>')"
   ```

5. **The access and the component**, by an administrator of the cluster: uncomment `components` in
   `production/kustomization.yaml`, then
   `kubectl apply -f deployments/k8s/access/github-deployer.yaml && kubectl apply -k deployments/k8s/production`. From then on the
   deploy keeps them up to date.
6. **A first backup now**, and its log:
   `kubectl -n akoste create job --from=cronjob/postgres-backup backup-first && kubectl -n akoste logs -f job/backup-first -c send`.
7. **The alert**: set the repository variable `BACKUPS` to `on` (Settings → Secrets and variables → Actions → Variables). The
   workflow `backup-check` then fails every morning the last success is older than 26 hours, and GitHub emails the owner.

**To restore** (into an empty database, never over the one in use), from a machine with rclone, `pg_restore` and `psql` 16, with
rclone's environment set as in the Secret above (`RCLONE_CONFIG_S3_*`, `RCLONE_CONFIG_BACKUP_*`, the passphrases obscured, and
`RCLONE_CONFIG_S3_TYPE=s3 RCLONE_CONFIG_S3_PROVIDER=Other RCLONE_CONFIG_BACKUP_TYPE=crypt
RCLONE_CONFIG_BACKUP_FILENAME_ENCRYPTION=off RCLONE_CONFIG_BACKUP_DIRECTORY_NAME_ENCRYPTION=false`), and S3 credentials that may
read the bucket (not the job's):

```bash
rclone lsf -R backup:akoste/ | tail                     # the latest backups
deployments/k8s/components/backup/restore.sh akoste/2026/12/akoste-20261222T021700Z.dump "postgresql://…/akoste_restored"
```

It fetches and decrypts the dump, restores it, releases the outbox claims (`release.sql`), checks the database (`check.sql`:
no staged or claimed outbox entry, no night booked by no booking, no payment of no booking) and says how long each step took.
Then, to put it in use: scale the API to 0, point `DATABASE_URL` at the restored database (or restore into a fresh `postgres`
volume the same way), and scale it back; the API starts on it, and the relay publishes what the outbox holds.

**An exercise**, every quarter: restore the latest backup into a scratch database, note the time `restore.sh` reports (the RTO),
and the age of the backup (the RPO, a day at most with a nightly backup).

## Monitoring

The API serves its metrics on port 9464 (`METRICS_PORT`), beside its own and never through the Service or the ingress
([ADR 211](../../docs/adr/0211-the-operators-watch-the-objectives-and-are-emailed-when-one-slips.md)): each request's time by its
method, its route's template and its status (never an id, an address or anything a person wrote), how long write transactions
waited for the write lock and held it, the pool's connections, and, read at each scrape, the outbox entries waiting, the approved
operations running, the requests to Stripe with no certain answer and those held, and the calendar conflicts.

The component `components/monitoring` adds a Prometheus that scrapes them every 30 seconds and keeps them 15 days on a 5 GiB volume
(about 300 MB of memory), its alerts, and an Alertmanager that emails them through the SMTP server of "Emails over SMTP". The
alerts follow the objectives: 99.5 % of the requests answered without a server error (the error budget burning 14.4 times too fast
pages, 6 times too fast for six hours tickets), 95 % of them in under 500 ms, the API answering; and the operations: writes waiting
for the lock, the pool exhausted, the outbox behind, a request to Stripe held (ADR 206), an approved operation stuck (ADR 203). The
probes and the MCP calls that wait for a person's approval count towards neither objective. A page is emailed again every 2 hours
while it lasts, a ticket twice a day, and each says when it is resolved.

**Once, to turn it on:**

1. **The address the alerts go to**: add `ALERT_EMAIL=<address>` to `production/config.env`. The SMTP settings of `akoste-secrets`
   (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`) send them; nothing else is needed.
2. **The access and the component**, by an administrator of the cluster: add `../components/monitoring` to `components` in
   `production/kustomization.yaml`, then
   `kubectl apply -f deployments/k8s/access/github-deployer.yaml && kubectl apply -k deployments/k8s/production`. From then on the
   deploy keeps them up to date.
3. **A test alert**, to see the email arrive:
   `kubectl -n akoste port-forward deploy/alertmanager 9093` and, in another shell,
   `amtool alert add AkosteTest severity=ticket summary="A test" --alertmanager.url=http://localhost:9093`.

**To read it**: `kubectl -n akoste port-forward deploy/prometheus 9090`, then http://localhost:9090 (Alerts lists what fires; a
query such as `akoste:latency:p95_10m` or `akoste:server_errors:ratio_rate1h` draws an objective).

**To change an alert**: edit `components/monitoring/rules.yml` and its tests `rules.test.yml`, and check both with
`promtool check config` and `promtool test rules rules.test.yml` (CI runs them).

## Schema migrations

The API applies the schema at its start (ADR 209): each table a context declares is created once, and each dated migration runs once,
in one transaction, under the database's lock. A start that finds every step applied takes no lock. A migration changed after it ran
stops the start: a merged migration is never edited, a new one is added. `architecture.schema_steps` lists what ran, and when.

A change is made in two deployments, so that the version still running keeps working while the next one starts:

1. **Expand.** Add the column, the table, the index; make the new code write both shapes. Nothing is removed.
2. **Contract**, in a later deployment, once no running version reads the old shape: the migration that removes it, declared
   `destructive`.

A destructive migration is withheld unless `ALLOW_DESTRUCTIVE_MIGRATIONS=true`: the API starts without it and logs
`The destructive migration <id> is withheld`. To apply it:

1. Take a backup (see *Backups*) and check it was written.
2. Stop every replica: `kubectl -n akoste scale deployment/akoste-api --replicas=0`. A destructive migration refuses to run while
   another copy of the API serves (ADR 220): during a rolling update the old replicas would read what it removes. Refused, the new
   replica does not start (`The destructive migrations … run only when no other copy of the API serves`), and the old ones keep
   serving: nothing is lost, the deploy waits.
3. Set `ALLOW_DESTRUCTIVE_MIGRATIONS=true` in `production/config.env` and deploy: the deploy brings back the two replicas, and the
   first to start applies the step. Check the log says the step was taken.
4. Set it back to `false` and deploy again.

## Two replicas

The API runs as two replicas (ADR 220), updated one at a time: a new one starts, migrates and is ready before an old one stops
(`maxSurge: 1`, `maxUnavailable: 0`), and a node drained evicts one at a time (the disruption budget). They are spread over the
nodes when the cluster has several. What one request leaves for the next is in PostgreSQL, so either replica answers it: the
interaction and the pending second factor of a sign-in, the operation a 202 named (stored before the 202 is answered), what an
assistant's client said of the views, the expiry a Checkout Session was first asked with, the rate limits. The sweeps run in the
replica that leads (ADR 182), each replica relays the outbox entries it claims (ADR 184). Each replica opens 12 connections to
PostgreSQL (its pool of 10, its leadership's and the one it listens on for the others' wake-ups, ADR 221): 36 during an update,
of the 100 PostgreSQL allows. A replica that stops gives back the commands it did not decide and wakes the other, which takes
them and, if the lead moved, runs the sweeps at once.

**Once, by an administrator, before the first deploy with two replicas**: the deploy's account may change the disruption budget,
never create it, so apply the access and the overlay once:
`kubectl apply -f deployments/k8s/access/github-deployer.yaml && kubectl apply -k deployments/k8s/production`.

## Write locks

Write transactions run side by side, each locking the listing or the traveller it decides about (`WRITE_LOCKS=resources`, ADR 217, in
[`production/config.env`](production/config.env) since 23 December 2026), or one at a time under one database lock (`global`). Every
rule ADR 214 lists is held by a lock of its own since ADR 218. After a deploy, watch the write metrics (ADR 211) and the log's
`lost a race` lines; to go back, set `global` and deploy: nothing is stored differently.

## Akoste's own authorization server

Akoste signs a person in for an assistant itself, with the account's password and second factor, and issues the tokens of
its MCP resource (ADR 137, `src/Bootstrap/OAuth`). `OAUTH_ISSUER` (the API's origin) is in [`production/config.env`](production/config.env);
the server starts once `OAUTH_SIGNING_KEYS` is in `akoste-secrets` too: a JSON Web Key Set of EC P-256 private keys, each with
its `kid`, the first one signing. Make one, on any machine, from the repository (it prints the line to paste):

```bash
node --input-type=module -e "import { generateKeyPair, exportJWK } from 'jose';
const { privateKey } = await generateKeyPair('ES256', { extractable: true });
const kid = new Date().toISOString().slice(0, 10);
console.log('OAUTH_SIGNING_KEYS=' + JSON.stringify({ keys: [{ ...(await exportJWK(privateKey)), kid }] }));"
```

The key is a secret: never commit it. To rotate it, put the new key first and keep the old one after it for an hour (the
life of an access token), then remove the old one.

`MCP_AUTHORIZATION_SERVER=akoste` in `production/config.env` makes the protected resource metadata name Akoste's issuer
(ADR 137, step 2): an assistant that connects from then on signs in on Akoste, and one connected through the Auth0 tenant
(`AUTH0_DOMAIN`) keeps working until its tokens lapse, since the tokens of both are accepted. Without `OAUTH_SIGNING_KEYS`
the server does not start and the metadata keeps naming the tenant, so the switch never names an issuer that does not
answer. Once deployed, check it from anywhere:

```bash
curl -s https://api.akoste.exostic.com/.well-known/oauth-protected-resource/mcp   # authorization_servers: the API's origin
curl -s https://api.akoste.exostic.com/.well-known/oauth-authorization-server     # the issuer's metadata
```

Then validate it in each assistant (ChatGPT, Claude, Codex): connect, sign in with the password and the second factor,
consent, call a tool that needs the account, let it refresh after an hour, and revoke it from the account page.
