# 126. A hotel's texts are translated by its establishment and its types; the reader's language is chosen by one rule

## Context

A listing could be translated (request 85): its own text in its default language, a translation per
other language, and the reader's `Accept-Language` choosing among them. A hotel could not: its establishment's description and
each room type's name and description existed in one language, and the units it added as listings carried that text (PR 76 gave
the units the type's language). On 7 December 2026 the owner asked whether descriptions could exist in several languages, and
agreed that hotels should have what listings have: a translation of the establishment, of each type, the units following, and
the traveller reading in their language on the page, the search and over MCP.

## Decision

- **A type is translated where it is written.** `TranslateRoomType` (`PUT /establishments/{id}/room-types/{type}/translations/{language}`,
  a name and a description) writes the type's text in a language: in the type's own language it replaces its own text, in
  another it adds or replaces that language's translation; the same text records nothing. It records `RoomTypeTranslated`, which
  Hotels publishes as the integration event of the same name (the type, its units, the language, the text).
- **The units follow.** Listings reacts to `RoomTypeTranslated` by translating each unit's listing in that language, unless the
  listing is gone, archived or already says it. A unit added later carries the type's translations in `UnitsAdded` (an optional
  field, `translations`), and is translated as it is created. A unit's own listing translation, written by hand, is overwritten
  by the next translation of its type in that language: the type is the hotel's text.
- **An establishment is translated too.** `TranslateEstablishment` (`PUT /establishments/{id}/translations/{language}`, a
  description) works the same way and records `EstablishmentTranslated`, which nothing outside Hotels needs. An establishment
  takes its own language when it is opened (`language`, optional); one opened without it has none, and its own text is answered
  when no translation fits.
- **One rule chooses the reader's language.** The rule that chooses a text from `Accept-Language` (request 85) moves from Listings
  to the shared kernel (`chooseLanguage`, `normaliseLanguageTag`), and Hotels' reads (`GetEstablishment`, `GetRoomType`,
  `SearchRoomTypes`) apply it: a traveller reads the establishment and the types in the language they ask for when one is
  written, in the own language otherwise. The host's own read (`GetMyEstablishments`) answers the own text and every
  translation, to edit them.
- **A text without a language is given one by writing it in it** (added on 7 December 2026, after the first production
  translations). A type or an establishment made before it had a language has none, and a reader who asks for its own language
  (`fr, en` for a French hotel) would be answered the first translation they also accept. Writing its own text, unchanged, in a
  language says which language it is in: the type or the establishment takes that language as its own, and keeps no translation
  in it. A different text in that language is a translation, as before.

## Consequences

- A translation is written by a person or an agent, never by the platform: the text is the host's.
- The shared kernel gains the language rule: a change of how a language is chosen is one change, for listings and hotels alike.
- The integration event `UnitsAdded` gains an optional field, a compatible change; `RoomTypeTranslated` is a new event in the
  published language from Hotels to Listings, on the relationship that already carries `UnitsAdded`.
