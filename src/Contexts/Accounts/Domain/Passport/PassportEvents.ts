import { DomainEvent } from '@Architecture/Domain';

/** A traveller's passport was opened, by the first change they made to it (ADR 145). */
export class PassportOpenedEvent extends DomainEvent<{ passportId: string; accountId: string }> {}

/** A traveller described themself on their passport: their name, presentation, languages, city. */
export class PassportDescribedEvent extends DomainEvent<{ accountId: string }> {}

/** A traveller chose which elements of their passport a host sees. `shown` is every element shown since. */
export class PassportVisibilitySetEvent extends DomainEvent<{ accountId: string; shown: string[] }> {}

/** A traveller set the photo of their passport; `photoId` is the photo's, born here. */
export class PassportPhotoSetEvent extends DomainEvent<{ accountId: string; photoId: string }> {}

/** The photo of a passport was removed: by its traveller, or by moderation once a report of it was upheld. */
export class PassportPhotoRemovedEvent extends DomainEvent<{
  accountId: string;
  photoId: string;
  by: 'traveller' | 'moderation';
}> {}

/** A traveller set their travel preferences, which are theirs alone. */
export class TravelPreferencesSetEvent extends DomainEvent<{ accountId: string }> {}

/** A host reported the photo of a traveller's passport; `reportId` is born here and kept by Moderation. */
export class PassportPhotoReportedEvent extends DomainEvent<{
  reportId: string;
  accountId: string;
  photoId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}> {}

/** A passport was erased with the account that closed (ADR 52, ADR 145). */
export class PassportErasedEvent extends DomainEvent<{ accountId: string }> {}

/** An upload link was opened for the passport's photo, until `expiresAt`; its secret is never in the event. */
export class PassportPhotoUploadLinkOpenedEvent extends DomainEvent<{ accountId: string; expiresAt: string }> {}

/** The upload link of the passport's photo was closed: replaced by a new one, or used. */
export class PassportPhotoUploadLinkClosedEvent extends DomainEvent<{ accountId: string }> {}
