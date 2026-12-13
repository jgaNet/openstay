# Demo accounts for app review

The ChatGPT App and the Claude plugin are reviewed by people who sign in with a test account. `seed.mjs` makes those
accounts through the public API, like any account, on two aliases of the support mailbox:

| Account   | Email                               | What it holds                                                                 |
| --------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| Host      | `openstay+demo-hote@exostic.com`     | Two published Lisbon listings: _The Alfama flat_ (on request), _Baixa studio_ (instant) |
| Traveller | `openstay+demo-voyageur@exostic.com` | A confirmed booking at the studio (7–10 June 2027), a request at the flat (14–17 June 2027) |

Both listings are under 120 € a night and free on 12–16 May 2027, the dates of the review cases in
[`plugins/openstay/plugin.json`](../../plugins/openstay/plugin.json).

## Before the first run

1. **Terms in force.** An account accepts the version in force; with none published the script stops and says so.
   Publish one with `POST /v1/admin/terms` (an administrator of `ADMIN_EMAILS`).
2. **Aliases.** The mailbox must deliver `openstay+…@exostic.com` to `openstay@exostic.com`: the script asks for the
   6-digit code each alias receives.

## Run

```bash
node deployments/demo/seed.mjs              # everything; what exists is kept, so it can be run again
node deployments/demo/seed.mjs --request    # a new request at the flat, once the last one expired (24 h) or was decided
```

The passwords are generated and printed when `DEMO_HOST_PASSWORD` and `DEMO_TRAVELLER_PASSWORD` are not set; set them on
any later run. They go in the review form and a password manager, never in this repository. `OPENSTAY_API` points the
script at another server (`http://localhost:8080/v1`), `DEMO_MAILBOX` at another mailbox.

## Then, for the assistant

The assistant signs in through Auth0, not with the Port Ouvert password: sign in once with each alias on the connector's
sign-in page, and open the verification link Auth0 sends. The two accounts are linked when both emails are verified.

The request at the flat waits 24 hours for its host: run `--request` shortly before submitting, so the reviewer finds
one to accept.
