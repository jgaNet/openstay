# Les textes juridiques d'Akoste

- [`conditions-2026.1.fr.md`](conditions-2026.1.fr.md): draft of the terms of use, version 2026.1. It is published by an
  administrator (`POST /v1/admin/terms`, ADR 96), and the site's `/terms/` page then shows it.
- The privacy policy and the legal notice live on the site: `site/privacy/`, `site/terms/` (FR) and `site/en/…` (EN).

These texts were written from what the code does on 16 December 2026. **They are not legal advice: have a lawyer review
them before publishing.**

## Commitments the code holds

- **A new version is announced before it takes effect** (art. 4.2). `POST /v1/admin/terms` takes an optional `effectiveAt`. The
  first version takes effect at its publication; any later one at least 15 days after it (refused `TermsNoticeTooShort` otherwise),
  and every open account is told in the app and by email, with the date and a link to `/terms/`. Thirty days for an important change
  for professional hosts is the administrator's choice of date. `GET /v1/terms` answers the version in force and the next one
  (`upcoming`); a person may accept the next one in advance from their account page. The exception for a change imposed by law or an
  unforeseen danger is not modelled: such a version still waits 15 days.
- **Minimum age of eighteen** (art. 3.1). Accepting the terms is the declaration: the sign-up form asks for a ticked box « J'ai 18 ans
  ou plus et j'accepte les conditions d'utilisation », and the account page's acceptance button says the same. No age is stored.
- **A moderation decision is explained to the people it concerns, and can be appealed** (art. 18.2, 18.4, 18.5; DSA art. 16,
  17 and 20; ADR 154). The administrator's note is the statement of reasons. When a report is upheld, the owner of the
  content (the author of a message or a review, the host of a listing, the account of a passport photo) is told in the app and by
  email that it was taken down, why, and until when (six months) it can be appealed, with a link to `/appeal/?report=<id>`; upheld
  or dismissed, those who reported it are told what was decided, without the note (a reporter who owns the content is told as
  its owner only). These notices are owed: no preference turns them off. The
  owner appeals once, with a reason (`POST /v1/reports/{id}/appeal`, refused `NotTheOwner`, `DecisionNotUpheld`,
  `AlreadyAppealed`, `AppealPeriodOver`, `InvalidAppealReason`); another administrator than the one who decided confirms or
  reverses it with a note (`/admin/reports/`, `POST /v1/admin/reports/{id}/appeal/confirm|reverse`, refused
  `CannotAnswerOwnDecision`), and a reversal gives the content back (the message shown again, the review restored, the listing
  reinstated). The owner and the reporters are told the answer. A suspended or reinstated account, and a reinstated listing, are told why too; a
  suspended account, which can no longer sign in, contests by writing to support.
- **A professional host names its consumer mediator** (art. 6.9; Code de la consommation L. 612-1). The trader information
  (`PUT /v1/hosts/me/trader`) takes an optional `mediator: { name, website }`, refused `TraderMediatorNameLength` or
  `TraderMediatorWebsite` (an https address); the listing and room pages show it to travellers with a link to its site. It is
  not required: the host stays responsible for adhering to one, and the form says it is compulsory for letting to consumers.

## To fill in before publishing

- **Consumer mediator** (terms, art. 26.2; Code de la consommation L. 612-1). Membership is compulsory for a platform open
  to consumers. EXOSTIC chooses a mediator listed by the CECMC (economie.gouv.fr/mediation-conso), signs up with them, and
  puts their name, postal address and website in the text.

- **The Stripe entity** (art. 9.2) the platform account is held with: Stripe Payments Europe, Ltd. for an account opened in
  France. Check it in the Stripe dashboard.

## Commitments the terms make that the code does not hold yet ⚑

The terms commit Akoste to the following. Until the code holds them, they are done by hand from akoste@exostic.com.

| Commitment | Article | What is missing |
| --- | --- | --- |
| Thirty days' notice before closing a professional host's account (P2B regulation 2019/1150) | 18.4, 25 | No delayed closure |
| Appeal of an account suspension (DSA art. 20) | 18.5 | The suspended account is told why and to write to support; the review by another administrator is done by hand |
| Send DAC7 data to the tax authority (directive 2021/514) | 6.4 | The yearly report exists (ADR 93); the sending is done by hand |
| Tax and social information to the host (CGI art. 242 bis) | 6.4 | To show on each payout or on the yearly statement |
| Keep accounting records for ten years, then delete them; the administration log five years | privacy policy | No purge exists |
| Transfers outside the EU: check that each provider is certified under the Data Privacy Framework, or sign its standard contractual clauses | privacy policy | Check each provider's data processing agreement (DPA) |

## Licences (decided on 16 December 2026)

The code is under `AGPL-3.0-or-later` ([`LICENSE`](../../LICENSE)); the texts and the documentation under `CC-BY-SA-4.0`.
The brand, the fonts, the plugin (MIT) and what users publish are left out: see the README's "Licence" section and
article 21.2.
