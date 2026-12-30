# 241. A member is told when a guide's voice is ready

Date: 2026-12-30. **Accepted**, by the maintainer. Once the voice worked in production, the maintainer asked for « une notification pour
dire que la voix est prête, ainsi on peut mettre à jour sans recharger ». The questions of the storm `guide-voice-ready` were decided the
same day.

## Context

A guide's steps are said by the server's voice soon after the guide is saved (ADR 240), a step at a time, by a sweep. Until then, the
player tells each step with the device's voice. Its picker offers « Voix d'Akoste » only once a step has its sound, and only after the
page is loaded again. The member who saved the guide does not know when to come back.

## Decision

- **Trips tells, Notifications says.** Once the voice owes a guide nothing more and at least one step has its sound, the guide records
  that it is told, once, for the member who wrote or revised it last. Trips publishes it as `VisitGuideVoiced`, and Notifications owes
  that member one notice. This is a new relationship, Trips → Notifications, a published language read through an anti-corruption
  handler.
- **Who and when.** Only the member who wrote or revised the guide is told, once every step is said. A step the voice gave up on, after
  its three attempts, counts as said. A guide none of whose steps could be said tells nobody. Sounds made again by the server alone (a
  new way of reading, as on 30 December 2026) tell nobody.
- **The inbox and the devices, never email.** The notice is listed in the inbox and pushed to the member's devices (ADR 129). The
  notice services accept it without sending an email. No preference turns it off: it comes once, after a save the member made.
- **The page updates on its own.** While the voice still owes a guide a step, the player asks for the guide again from time to time.
  When a push arrives, the site's worker tells its open pages, which ask at once. The picker then offers « Voix d'Akoste » without the
  page being loaded again.

## Consequences

- A guide keeps the member to tell until it is told (`voice_announce_to`). A revision moves it to whoever revised it.
- The player asks for the guide while its sounds are being made, which costs a few requests a minute for one open page.
