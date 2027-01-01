# 244. The memories of a trip

Date: 2027-01-01. **Proposed**. The maintainer said of the « À faire » tab of « Aujourd'hui »: « J'ai l'impression que cette section
n'est pas utile. Ça fait doublons », then asked: « On pourrait avoir un onglet pour gérer les souvenirs ? ». Decided the same day: the
tab replaces « À faire » on a phone; a memory is a photo or a note; the trip's members see them all. Three questions are still open
(below), decided before the code.

## Context

On a phone, « Aujourd'hui » has four tabs: the day, the trip, « À faire » and the messages. « À faire » lists the same tasks as the
yellow steps at the head of the day's thread. A trip keeps what is planned, booked, visited and guided, but nothing of what the
travellers lived: no photo, no word.

## Decision

- **A memory belongs to a trip.** It is a photo, with a short caption if wanted, or a note; it is of a day of the trip and, when it is,
  of one of its visits. It is an aggregate of its own, `TripMemory`, in Trips: a trip may keep hundreds, and adding one never waits on
  the trip's own writes.
- **The trip's members keep them together.** Every member adds their own and sees all of them; only its author changes or removes a
  memory. Nobody outside the trip reads them.
- **They go with the trip.** A trip deleted removes its memories; a photo's bytes are removed once its removal is durable, as a
  listing's are (the storm listing-photos).
- **Their bytes are kept as a listing's photos are:** in the European bucket, behind a port of Trips named for what it does; with no
  bucket configured, adding a photo is refused by name, never a 5xx. A note needs no bucket.
- **« Souvenirs » takes the place of « À faire »** on a phone's « Aujourd'hui »: the tasks stay at the head of the day's thread, and
  their count moves to the day's tab. On a computer the side column keeps its list of tasks: the day's thread is not there.

## Open

- How a photo is read: an unguessable address in the bucket, or served behind the sign-in to the members only.
- A member who leaves the trip, or is removed from it: their memories stay in the album, or go with them.
- A photo's rules and a trip's room: proposed as a listing's photo (JPEG, PNG or WebP, 10 MB, upright, its metadata and place
  removed), 300 photos a trip, 2,000 characters a note.

## Consequences

- A new aggregate, its table and its routes under `/trips/{tripId}/memories`; a new port of Trips for the photos' bytes.
- « Aujourd'hui » on a phone: the « À faire » tab goes; its tests move to the day's thread and the new tab.
