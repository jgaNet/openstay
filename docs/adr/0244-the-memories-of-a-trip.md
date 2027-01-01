# 244. The memories of a trip

Date: 2027-01-01. **Proposed**. The maintainer said of the « À faire » tab of « Aujourd'hui »: « J'ai l'impression que cette section
n'est pas utile. Ça fait doublons », then asked: « On pourrait avoir un onglet pour gérer les souvenirs ? ». Decided the same day: the
tab replaces « À faire » on a phone; a memory is a photo or a note; the trip's members see them all. Three questions are still open
(below), decided before the code. Then: « Les mettre sur le web et les partager se fait seulement par choix. Ça pourrait être une fonctionnalité payante car potentiellement prendre de la place ».

## Context

On a phone, « Aujourd'hui » has four tabs: the day, the trip, « À faire » and the messages. « À faire » lists the same tasks as the
yellow steps at the head of the day's thread. A trip keeps what is planned, booked, visited and guided, but nothing of what the
travellers lived: no photo, no word.

## Decision

- **A memory belongs to a trip.** It is a photo, with a short caption if wanted, or a note; it is of a day of the trip and, when it is,
  of one of its visits.
- **A photo stays on the device unless its author puts it online.** The web app cannot read a phone's gallery by itself: the traveller
  chooses photos from it, several at once, and the device reads each one's date and place to sort it under the right day and the
  nearest visit. The photo is kept in the web app's own storage on that device; only that device shows it, and nothing leaves it.
- **Online is a choice.** A photo its author puts online is kept by Akoste, in the European bucket behind a port of Trips, and served
  to the trip's signed-in members only, never at a public address; it becomes a `TripMemory` every member sees. Only its author
  changes or removes it. A member who leaves keeps their memories in the album; they may remove them before.
- **Online may be paid**, since photos take room. Akoste takes no commission and has no payment for a feature yet: until one is
  decided, putting photos online is a feature reserved to chosen accounts (ADR 223).
- **The rules of a photo put online:** a JPEG, a PNG or a WebP read from its bytes, 10 MB at most, turned upright and stripped of its
  metadata, the place included; 300 photos a trip; 2,000 characters a note or a caption. A trip deleted removes its memories, and the
  bytes go once the removal is durable. With no bucket configured, putting a photo online is refused by name, never a 5xx.
- **« Souvenirs » takes the place of « À faire »** on a phone's « Aujourd'hui »: the tasks stay at the head of the day's thread, and
  their count moves to the day's tab. On a computer the side column keeps its list of tasks.

## Open

- A note: kept on the device too, or online and shared with the members.
- Putting photos online paid from the start, or reserved to chosen accounts until a payment exists (a decision of its own).

## What a device keeps

A photo kept on the device is a copy in the browser's storage: it takes room on the phone, and a browser may clear it — Safari on an
iPhone does after some weeks without a visit, unless Akoste is installed on the home screen. The tab says so, and offers to put online
what the traveller does not want to lose.

## Consequences

- A new aggregate, its table and its routes under `/trips/{tripId}/memories`; a new port of Trips for the photos' bytes.
- « Aujourd'hui » on a phone: the « À faire » tab goes; its tests move to the day's thread and the new tab.
