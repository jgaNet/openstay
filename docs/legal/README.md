# Les textes juridiques d'Akoste

- [`conditions-2026.1.fr.md`](conditions-2026.1.fr.md): draft of the terms of use, version 2026.1. It is published by an
  administrator (`POST /v1/admin/terms`, ADR 96), and the site's `/terms/` page then shows it.
- The privacy policy and the legal notice live on the site: `site/privacy/`, `site/terms/` (FR) and `site/en/…` (EN).

These texts were written from what the code does on 16 December 2026. **They are not legal advice: have a lawyer review
them before publishing.**

## To fill in before publishing

- **Consumer mediator** (terms, art. 26.2; Code de la consommation L. 612-1). Membership is compulsory for a platform open
  to consumers. EXOSTIC chooses a mediator listed by the CECMC (economie.gouv.fr/mediation-conso), signs up with them, and
  puts their name, postal address and website in the text.
- **Code licence** (art. 21.2): the repository has no `LICENSE` file, yet the site says "Open source". Choose a licence
  (MIT, AGPL-3.0…) and add the file.
- **The Stripe entity** (art. 9.2) the platform account is held with: Stripe Payments Europe, Ltd. for an account opened in
  France. Check it in the Stripe dashboard.

## Commitments the terms make that the code does not hold yet ⚑

The terms commit Akoste to the following. Until the code holds them, they are done by hand from akoste@exostic.com.

| Commitment | Article | What is missing |
| --- | --- | --- |
| Tell the person affected by a moderation decision, with its reasons (DSA art. 17) | 18.4 | No notice is sent for a hidden message, a removed review, or a suspended listing or account |
| Internal appeal within six months, reviewed by another administrator (DSA art. 20) | 18.5 | No appeal flow |
| Tell the author of a report what was decided (DSA art. 16) | 18.2 | The decision is recorded, but the author is not told |
| Thirty days' notice before closing a professional host's account (P2B regulation 2019/1150) | 18.4, 25 | No delayed closure |
| Announce a new version of the terms 15 days (30 days for an important change for professionals) before it takes effect | 4.2 | A new version takes effect as soon as it is published, with no email |
| Send DAC7 data to the tax authority (directive 2021/514) | 6.4 | The yearly report exists (ADR 93); the sending is done by hand |
| Tax and social information to the host (CGI art. 242 bis) | 6.4 | To show on each payout or on the yearly statement |
| Minimum age of eighteen | 3.1 | No age is asked at sign-up: add a box to tick |
| Keep accounting records for ten years, then delete them; the administration log five years | privacy policy | No purge exists |
| A decision that affects someone is explained to them and can be appealed (pages `/terms/`, "Signaler un contenu") | site | Same as articles 18.4 and 18.5 above |
| Transfers outside the EU: check that each provider is certified under the Data Privacy Framework, or sign its standard contractual clauses | privacy policy | Check each provider's data processing agreement (DPA) |
