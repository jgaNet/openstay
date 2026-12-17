# 169. The emails about one booking, or one conversation, are one thread

Date: 2026-12-17. **Accepted**, by the maintainer, on the request to keep the emails about one booking together in a mailbox, with a
preview that says what happened, and to do the same for the emails about the messages of a conversation.

## Context

Each notice is an email whose subject says what happened: « Un voyageur a annulé son séjour », « Nouveau message sur Akoste ». Gmail
groups emails by their subject: two cancellations of two different stays, or the messages of every conversation, end up in one thread,
while the emails about one stay (requested, confirmed, paid, cancelled) are scattered under as many subjects. Apple Mail, Outlook and
Thunderbird group by the headers that say which email one follows (`In-Reply-To`, `References`), which the notices never carried.

## Decision

- **Every email that names a booking or a conversation belongs to its thread**: it follows a root no email carries, `<booking-{id}@…>`
  or `<conversation-{id}@…>`, named in `In-Reply-To` and `References`; its own `Message-ID` stays the notice's id. The host and the
  traveller each have their thread, in their own mailbox.
- **Its subject names the thread, the same for every email of it**, so that Gmail, which also wants the same subject, keeps them together:
  - a booking: its listing's title and its stay, « Maison au Gué-d'Alléré · 14–15 janv. 2027 »;
  - a conversation about a listing: the other side's name and the listing, « Marie D. · Maison au Gué-d'Alléré »;
  - a conversation with the Akoste team: « Équipe Akoste », and for an administrator « Équipe Akoste · Marie D. ».
- **What happened leads the preview** a mailbox shows beside the subject (the HTML's hidden first line, the plain text's first line):
  the event and its sentence, « Un voyageur a annulé son séjour — Le voyageur a annulé son séjour du 14 janvier au 15 janvier 2027… »;
  for a message, who wrote, « Marie D. vous a écrit. ». The email's heading still says what happened.
- The listing's title, the stay's dates and the names are read when the email is sent, through `INotificationSubjects` (ADR 168), which
  gains `ofConversation` and the booking's `stay`; a conversation is read from Messaging's read models: **Messaging → Notifications**
  is declared as an owned port beside the integration event. Nothing is kept. When nothing answers (the booking or the conversation is
  no longer read, nothing is wired), the email keeps the subject of what happened, and its thread's headers.
- A notice about the account itself (a welcome, a password, the terms) is in no thread, as before.

## Consequences

- A mailbox shows one line per stay and per conversation, its count rising with each email; the newest says what happened in its preview.
- A listing renamed between two emails starts a new thread in Gmail; Apple Mail, Outlook and Thunderbird keep it in the same one.
- Sending a notice about a booking or a conversation reads up to one booking, one listing and one passport more.
