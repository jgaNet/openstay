# 124. A host proposes a setting the list lacks, and an administrator decides it once for every listing

## Context

ADR 122 gave a listing settings from a closed list, and left one door open: a setting the list lacks may be proposed by a host, and
becomes searchable once an administrator validates it. On 6 December 2026 the owner decided how (the storm
`conventions/storms/listing-setting-proposals.yaml`): a host gives the wording and the family; an administrator accepts, merges or
refuses, with an email to the host in all three cases; the same wording proposed by several hosts is decided once for all of them;
a listing has at most three proposals waiting.

## Decision

- **A proposal is a listing's** (`POST /listings/{id}/setting-proposals`, `SettingProposed`): its wording, 1 to 40 characters in the
  host's language, and one of the four families of ADR 122. It shows on the listing at once, under its wording, and no search finds
  it. The listing refuses a fourth waiting proposal (`TooManySettingProposals`), the same wording twice (`SettingAlreadyProposed`),
  a wording outside 1 to 40 characters (`InvalidSettingWording`) and a family outside the four (`UnknownSettingFamily`).
- **The same words are one proposal.** A wording is keyed by how it reads — lower case, accents, spaces and hyphens aside — and the
  key is a `SettingProposal`, opened by the first listing that proposes it (`SettingProposalOpened`). An administrator's decision is
  the proposal's, once: `AcceptSettingProposal` (the name it is searched by, its family, its French and English labels),
  `MergeSettingProposal` (into a setting of the list) or `RefuseSettingProposal` (with a reason, 1 to 500 characters). A decided
  proposal refuses a second decision (`SettingProposalAlreadyDecided`); an accepted name must be new to the list
  (`SettingAlreadyListed`) and in lower case words joined by hyphens (`InvalidSettingName`).
- **A decision holds later too.** A wording that reads as an accepted or merged proposal, or as the label of a setting of the list,
  is refused at once (`SettingAlreadyListed`, with the setting's name: the host declares it); one that reads as a refused proposal
  is refused at once (`SettingRefused`).
- **The decision settles every listing that proposed it**, in the reaction to it: the proposal leaves the listing and, accepted or
  merged, the setting joins the listing's (`ProposedSettingSettled`). The decision is an administrator decision of the audit log
  (`AdministratorDecided`: `setting-proposal-accepted`, `-merged`, `-refused`, ADR 70).
- **The host is told**, once per listing: Listings publishes `SettingProposalDecided`, a new relationship Listings → Notifications,
  and Notifications owes the host a notice in their language.
- **The list is the shared one followed by the accepted ones.** A listing declares any name of it (ADR 122's `UnknownSetting`
  otherwise); `GET /listing-settings` answers it, each accepted setting in its family with its labels; Booking asks Listings for its
  names through `ListingTerms` and refuses a search outside it (`UnknownFilterSetting`).
- **The queue** is `GET /admin/setting-proposals`: the proposals waiting, oldest first, each with its wording, family, and the
  listings that proposed it. Over MCP, an administrator's decision runs on their approval, as every moderation decision (ADR 117).

## Consequences

- The shared kernel's list stays the list that ships with the code; an accepted setting lives in Listings, and changing the shared
  list is still a change to the code.
- A host cannot withdraw a proposal: it leaves the listing when an administrator decides it.
