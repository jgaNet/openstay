# 85. An account's language is Accounts' fact, and each notice keeps the language of its recipient as it was when the notice was owed

Date: 2026-11-12. Feature 86 (the user's language). Accounts owns the language; Notifications owns the notice; the storm
(`conventions/storms/user-language.yaml`) decided the hot spot before the run.

## Context

A host in Lyon wants its notices in French, a traveller from Tokyo in Japanese. The notice service at `NOTIFY_URL` writes the
notices, and OpenStay tells it which language each recipient reads: every notice's body gains `lang`. The language is an
account's own: it is set at sign-up or by the account at any time, and read back only by the account. It is `en` until set, for
every account, including those created before this feature.

Notifications is the context that owes the notices and keeps them until the service accepts them (ADR 12, ADR 57, ADR 69, ADR 78).
A notice's body is fixed when it is made, so that every attempt sends the same notice under the same id. The language therefore has
to be asked for when the notice is owed, and kept with it: a later change of language changes only the notices that arise afterwards.

## Decisions

- **Accounts owns the language.** `Account` holds it as a value object, `AccountLanguage`, which accepts a tag of two or three
  letters, optionally a dash and a two-letter region (`en`, `fr`, `ja`, `en-GB`), ignoring case when given and keeping the language
  in lower case and the region in capitals. Anything else is refused with `MalformedLanguage`. Setting it is the command
  `SetLanguage` (`PUT /accounts/me/language`), a signed-in account's own; it records `LanguageSet` when the language changes, and
  changes nothing when the same one is given again. Sign-up takes an optional `language`, `en` when it is left out.
- **Accounts answers its read model.** `IAccountQueries.findLanguage(id)` answers the language of an account, closed ones included,
  or null when there is no such account. `GET /accounts/me` gains `language` from it. The export of one's data keeps its shape: the
  language is not added to the `AccountView` it carries.
- **Notifications asks for it through a port it owns.** `IRecipientLanguages` (`languageOf(accountId)`) lives in Notifications'
  Domain, beside the notice's own repository port, because the owing rules that ask it are Domain services, and the domain may
  import no Application code. It is answered by `AccountsRecipientLanguages`, an adapter in Notifications' Infrastructure over
  Accounts' read model (ADR 3: another context's Infrastructure may read a Domain port, not an Application one). The contract is
  `RecipientLanguages`, and the domain map declares the relationship Accounts → Notifications over an owned port, with the
  patterns customer-supplier and anti-corruption layer.
- **The owing rules ask when they make a notice.** `NoticeOwing`, `MessageNoticeOwing` and `EmailVerificationNoticeOwing` ask
  for the recipient's language after their own rules have said that a notice is owed, and before the notice is made, so a
  notice not owed asks for nothing. The recipient is the host of a stay, the traveller of a cancellation, the other side of a
  message, and the account of an email verification.
- **A notice keeps its language.** `Notice` carries `lang` in its body like every other field, stored in the notice's row. Every
  attempt to deliver it sends the same body, so a notice not yet accepted keeps the language it was owed in: changing one's
  language afterwards does not change it, and the service receives the same JSON each time.
- **Notices kept before this feature are `en`.** The column is added with `ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en'`:
  no account had a language before this feature, so every account read `en` when those notices arose.
- **An account the port cannot find reads `en`.** A stay's host or a message's party is an account that exists; the default is what
  every account reads until it sets one, so the adapter answers it rather than refusing the notice and retrying it forever.

## Consequences

- Accounts and Notifications are linked over a port, not an integration event: Notifications reads the language when it is
  owed, and no event announces it. `LanguageSet` is recorded for the account's own history and has no subscriber.
- A language is a tag that the domain validates and nothing more: which languages OpenStay has translations for is not decided
  here. Feature 85's listing languages are kept in Listings and read through Booking's own port; they are not the same fact.
- Revisit if a notice must be sent in the language the account reads at the moment of sending, rather than at the moment it arose:
  the body would then be built at delivery, and a notice already sent could not be told apart from one about to be sent.
