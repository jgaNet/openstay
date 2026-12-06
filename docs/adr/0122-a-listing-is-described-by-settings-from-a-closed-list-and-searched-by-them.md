# 122. A listing is described by settings from a closed list, and searched by them

## Context

A traveller searches by a city or an area, by price, by amenity and by pets (ADR 15). On 6 December 2026 the owner asked to search by
the kind of place too — the countryside, a city, by the sea — and decided how: a closed list, as exhaustive as it can be, offered to
the host to describe the place as well as possible; a setting the list lacks may be proposed by a host, and becomes searchable once an
administrator validates it; no setting is required.

## Decision

- **The settings are shared vocabulary**, as the amenities are (ADR 15): `SETTING_FAMILIES` in the shared kernel, in four families —
  where the place is (`surroundings`: seaside, mountains, countryside, city, village, forest…), what it looks onto (`view`), what is
  nearby (`nearby`: beach, ski slopes, hiking, shops, a station…), and what kind of place it is (`place`: cabin, chalet, farm,
  treehouse, unusual, eco-friendly…). Listings keeps what a host declares from it; Booking refuses a search that names a setting
  outside it.
- **A host declares the whole set** (`PUT /listings/{id}/settings`, `SettingsDeclared`), as for the amenities: the domain refuses a
  name outside the list (`UnknownSetting`), a name given twice (`RepeatedSetting`) and a body that is not a list
  (`InvalidSettings`), behind the 202 (API-BODY-SHAPE). A read gives them in the order of the list.
- **No setting is required.** The checklist asks for them after the amenities, as a step the host may leave for later; a listing
  with none is published, and found by every search that names none.
- **A search names settings** (`settings=seaside,sea-view`), comma-separated, and keeps a listing that has every one
  (`UnknownFilterSetting` for a name outside the list). It only removes listings, as every filter does.
- **The list and its labels are answered by OpenStay** (`GET /listing-settings`, anyone): each family and each setting labelled in
  the reader's language, French or English. The site and the assistant read the list there instead of keeping a copy.

## Consequences

- A setting the list lacks is a host's proposal, decided by an administrator: that is the next decision. Until then the list is
  changed only by a change to the shared kernel.
- A listing made before this decision has no setting until its host declares some.
