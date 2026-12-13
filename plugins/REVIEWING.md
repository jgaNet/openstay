# Submitting Port Ouvert to the ChatGPT plugin directory

What the reviewers need, and what only the publisher can do. This file is outside the package on purpose: reviewer
credentials and instructions go in the portal's **Review details** form, never in the ZIP, which refuses them.

## 1. The review data, in production

The five positive cases (`plugins/openstay/plugin.json`) run against what the reviewers find. A case whose data is missing
is the most common rejection, so this data is created once and kept:

| Account | Sign-in | What it holds |
| --- | --- | --- |
| **Reviewer** (`R`) | email and password, no second factor, no code by email | a **published** listing in **La Rochelle** (its host), which the 5th case blocks nights on |
| **Test host** (`H`) | any | a **published** listing in **La Rochelle**, **instant booking**, for 2 guests, **at most €120 a night**, free from 12 to 16 April 2027, which the 1st to 3rd cases find, price and book |

- Each listing's title says it is a test listing (« Logement de test — revue de l'app ChatGPT »), so a real traveller who finds it
  knows not to book it.
- `R` books `H`'s listing in the 3rd case. Once a review ends, cancel that booking (it frees the nights for the next review).
  In the 5th case, unblock 20 to 22 May 2027 on `R`'s listing.
- Before each submission, run the 5 cases in ChatGPT as `R`, on a network outside your own, with a new conversation.

## 2. Reviewer details (to paste in the portal)

> Sign in with the Port Ouvert test account below when ChatGPT asks to connect (Port Ouvert's sign-in page, email and password,
> no second factor). The account is a traveller and the host of one test listing in La Rochelle; another test listing in La
> Rochelle can be booked. Booking, paying, cancelling and publishing run on the person's approval: ChatGPT hands a link to
> Port Ouvert's page, where you grant the operation; nothing is booked or paid in the conversation, and no payment is needed
> to complete the cases.
>
> Email: `<R's email>` — Password: `<R's password>`

## 3. Only the publisher can

1. **Identity**: verify Exostic (business) or yourself (individual) on the OpenAI Platform; the name verified is the
   `developerName` the directory shows, and must match `plugin.json`'s.
2. **Project**: an organisation project with global data residency (not EU), and the `api.apps.write` permission.
3. **Demo video**: record the 5 positive cases, in ChatGPT, as `R`, and put its public URL in
   `review.demo_recording_url` (today a placeholder: `https://openstay.example/plugin/demo`).
4. **Logo**: `assets/icon.svg` and `assets/logo.svg` are the placeholder mark (square, valid); replace them with the brand's
   if there is one.
5. **Domain**: the portal shows a token when the server is connected; set `OPENAI_APPS_CHALLENGE` to it on the API and
   redeploy, so that `https://api.portouvert.exostic.com/.well-known/openai-apps-challenge` answers it (today 404, as expected
   without the variable).
6. **Submit**: `yarn plugin:zip`, upload `plugins/openstay.zip` as a plugin **With MCP**, connect
   `https://api.portouvert.exostic.com/mcp`, scan the tools, fill **Review details** with section 2, and submit.

## What is already in place

- The package: manifest, listing (fr and en), 5 skills, 5 positive and 3 negative cases, commerce statement, release notes.
- The server: Streamable HTTP at `/mcp`, OAuth (mixed access), 175 tools, each with `readOnlyHint`, `destructiveHint` and
  `openWorldHint`; `yarn plugin:discover https://api.portouvert.exostic.com/mcp` ends with « the server publishes this contract ».
- The pages: `/support/`, `/privacy/` (the data the tools return: email, booking dates and amounts, the other party's contact,
  the IBAN read back to its host), `/terms/`, in French and English, all answering 200.

After publication the directory re-reads the server daily: a tool that changes is reviewed on its own, with no new ZIP.
A change to the listing, the skills or these cases is a new ZIP and a new version.
