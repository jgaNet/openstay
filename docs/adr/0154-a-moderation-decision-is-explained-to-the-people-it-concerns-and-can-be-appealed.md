# 154. A moderation decision is explained to the people it concerns, and can be appealed

## Context

Today an administrator's decision on a report (ADR 66, ADR 67) is told only to the audit log and to the contexts that change what
they keep. The person whose message, review, listing or passport photo is taken down learns it by finding it gone. The people who
reported it learn nothing. An administrator's suspension of an account or a listing is not told to its holder either. The
Digital Services Act asks a platform to:

- tell the author of a report what was decided (art. 16(5));
- give the person a decision restricts a statement of reasons (art. 17);
- offer that person an internal appeal for six months, decided by someone other than the person who took the decision (art. 20).

Regulation 2019/1150 asks the same reasons for a professional host whose listing or account is suspended (art. 4). The terms of
use 2026.1 (docs/legal/conditions-2026.1.fr.md, article 18) promise all of this. On 16 December 2026 the owner asked for the code
to keep these promises.

## Decision

- **The case knows whose the subject is.** A moderation case keeps the account its subject belongs to: the message's sender, the
  review's author, the photo's traveller, or the listing's host, answered by the port `IListingHosts`. The reports Moderation
  receives already carry the first three. Cases kept before this decision have no owner. They are told to no one, and cannot be
  appealed until a new report is made.
- **A decision is said to the people it concerns.** When a case is closed, Moderation publishes `ModerationDecided`: the report,
  the kind and id of the subject, the outcome (`upheld`, `dismissed`), the owner, the reporters, the administrator's note, the
  time, and, for an upheld decision with an owner, the last day it can be appealed. Notifications owes:
  - each reporter a notice of the outcome, without the note;
  - the owner of an upheld subject a notice of what was removed or suspended, with the note as the statement of reasons and the
    way to appeal.
  The administrator's note is therefore read by the owner. The administrators' page and tools say so.
  This is a new relationship, Moderation → Notifications, declared in the context map.
- **An appeal.** The owner of a subject an upheld decision concerns may contest it, once, within six months of the decision:
  `POST /v1/reports/{id}/appeal` with a reason. Moderation refuses:
  - anyone else;
  - a dismissed decision;
  - a second appeal;
  - an appeal after the period.
  The administrators see the appeals beside the open reports. Another administrator than the one who decided answers it: the
  decision either stands (`confirm`) or is reversed (`reverse`), with a note. Moderation refuses the administrator who took the
  decision.
  - A reversed decision is published as `ReportReversed` (kind and id of the subject). Each context gives back what it took away:
    - Listings lifts the suspension by moderation;
    - Reviews shows the review again;
    - Messaging shows the message again;
    - Accounts cannot give a deleted photo back, so the traveller sets one again.
  - The outcome of the appeal is said with `ModerationDecided` (outcomes `appeal-confirmed`, `appeal-reversed`), to the owner and
    the reporters.
- **A suspension is explained.** The holder of an account an administrator suspends, and the host of a listing an administrator
  suspends, are told with the reason given, and told again when it is lifted. Both go through relationships the map declares
  already: Accounts → Notifications and Listings → Notifications.

## Consequences

- An administrator's note is written for the person concerned, not only for the other administrators.
- Every reporter of a subject is told once per decision. A subject reported by many accounts sends as many notices.
- A reversal needs two administrators. With one administrator, an appeal waits.
- Amends ADR 66 and ADR 67 on who learns of a decision.
